import { createHash } from "node:crypto";
import type { Sql } from "@/lib/db/client";
import {
  acquireLease,
  getReferences,
  getState,
  insertSnapshots,
  releaseLease,
  setState,
  syncRegistry,
  upsertReferences,
  type SnapshotRow,
  type StoredReference,
} from "@/lib/db/repo";
import type { Asset, MarketHoliday, SessionState } from "@/lib/domain/types";
import { solanaRpcUrl } from "@/lib/env";
import { sessionFor } from "@/lib/session";
import type { CoinGeckoClient } from "@/lib/sources/coingecko/client";
import { metalReferences } from "@/lib/sources/coingecko/rates";
import type { FinnhubClient } from "@/lib/sources/finnhub/client";
import type { JupiterClient } from "@/lib/sources/jupiter/client";
import { HttpError } from "@/lib/sources/http";
import { createMintScaleReader, type MintScaleReader } from "./mint-scale";
import { fillFromCoinGecko } from "./onchain-fallback";
import { sampleEveryMinutes } from "./cadence";
import { ILLIQUID_SLICES, isLiquid, needsRefresh, OFF_HOURS_ILLIQUID_SLICES, recentlyMissed, selectForRun, trackedTokens, type PriceChange } from "./plan";
import { equityReferenceOf, metalReferenceOf, snapshotToken } from "./snapshot";

export { equityReferenceOf, foreignReferenceOf, metalReferenceOf } from "./snapshot";

export const LEASE_NAME = "recorder";
export const LEASE_TTL_MS = 120_000;
export const HOLIDAYS_REFRESH_MS = 12 * 60 * 60 * 1000;
export const METALS_REFRESH_MS = 55 * 1000;
export const DEFAULT_MAX_REFERENCE_FETCHES = 55;
export const MAX_LIQUID_REFERENCE_FETCHES = 46;
// Measured from the start of the run: the last quote starts by 30s and times out by 34s, well inside the 60s cron limit.
export const QUOTE_DEADLINE_MS = 30_000;
// Finnhub's free plan allows 60 calls a minute per key; the rest is headroom for the holiday calendar and clock drift.
export const FINNHUB_QUOTES_PER_MINUTE = 55;
export const FINNHUB_CALLS_KEY = "finnhub_calls";

export interface RecorderDeps {
  db: Sql;
  registry: Asset[];
  jupiter: Pick<JupiterClient, "getPrices">;
  finnhub: Pick<FinnhubClient, "getQuote" | "getHolidays">;
  coingecko: Pick<CoinGeckoClient, "getExchangeRates"> & Partial<Pick<CoinGeckoClient, "getOnchainTokenPrices">>;
  mintScales?: MintScaleReader;
  holder: string;
  maxReferenceFetches?: number;
  clock?: () => number;
  maxOnchainPriceRequests?: number;
}

export type RecorderResult =
  | { status: "locked" }
  | {
      status: "ok";
      runIndex: number;
      selected: number;
      priced: number;
      coingeckoPriced: number;
      snapshots: number;
      referencesFetched: number;
      referenceErrors: number;
      actionable: number;
    };

interface HolidayState {
  fetchedAt: number;
  holidays: MarketHoliday[];
}

let defaultMintScales: MintScaleReader | null = null;

function mintScalesOf(deps: RecorderDeps): MintScaleReader {
  if (deps.mintScales) return deps.mintScales;
  defaultMintScales ??= createMintScaleReader({ rpcUrl: solanaRpcUrl() });
  return defaultMintScales;
}

export function registryHash(registry: Asset[]): string {
  return createHash("sha256").update(JSON.stringify(registry)).digest("hex");
}

async function loadHolidays(deps: RecorderDeps, now: number): Promise<MarketHoliday[]> {
  const cached = await getState<HolidayState>(deps.db, "holidays");
  if (cached && now - cached.fetchedAt < HOLIDAYS_REFRESH_MS) return cached.holidays;
  try {
    const holidays = await deps.finnhub.getHolidays();
    await setState(deps.db, "holidays", { fetchedAt: now, holidays } satisfies HolidayState);
    return holidays;
  } catch (error) {
    if (cached) return cached.holidays;
    throw error;
  }
}

export async function runRecorder(deps: RecorderDeps, now: number): Promise<RecorderResult> {
  const { db } = deps;
  const clock = deps.clock ?? Date.now;
  const runStartedAt = clock();
  if (!(await acquireLease(db, LEASE_NAME, deps.holder, LEASE_TTL_MS, now))) return { status: "locked" };

  try {
    const hash = registryHash(deps.registry);
    if ((await getState<string>(db, "registry_hash")) !== hash) {
      await syncRegistry(db, deps.registry);
      await setState(db, "registry_hash", hash);
    }

    const holidays = await loadHolidays(deps, now);
    const runIndex = (await getState<number>(db, "run_index")) ?? 0;
    const liquidity = (await getState<Record<string, number>>(db, "liquidity")) ?? {};
    const priceChanges = (await getState<Record<string, PriceChange>>(db, "price_changes")) ?? {};
    const misses = (await getState<Record<string, number>>(db, "reference_misses")) ?? {};

    const illiquidSlices = sampleEveryMinutes(now) === 1 ? ILLIQUID_SLICES : OFF_HOURS_ILLIQUID_SLICES;
    const selected = selectForRun(trackedTokens(deps.registry), liquidity, runIndex, illiquidSlices);
    const prices = await deps.jupiter.getPrices(
      selected.map(({ token }) => token.mint),
      now,
    );
    const coingeckoPriced = await fillFromCoinGecko(
      { coingecko: deps.coingecko, mintScales: () => mintScalesOf(deps), maxRequests: deps.maxOnchainPriceRequests },
      selected.map(({ token }) => token.mint),
      prices,
      now,
    );

    const sessions = new Map<string, SessionState>();
    const sessionOf = (asset: Asset) => {
      const cached = sessions.get(asset.assetClass);
      if (cached) return cached;
      const session = sessionFor(asset.assetClass, now, holidays);
      sessions.set(asset.assetClass, session);
      return session;
    };

    for (const { token } of selected) {
      const priced = prices.get(token.mint)?.token;
      liquidity[token.mint] = priced?.source === "jupiter" ? (priced.liquidityUsd ?? 0) : 0;
    }

    const priced = selected.filter(({ token }) => prices.has(token.mint));
    const equitySymbols = [...new Set(priced.map(({ asset }) => equityReferenceOf(asset)).filter((s): s is string => s !== null))];
    const metalSymbols = [...new Set(priced.map(({ asset }) => metalReferenceOf(asset)).filter((s): s is string => s !== null))];
    const stored = await getReferences(db, [...equitySymbols, ...metalSymbols]);

    const liquidSymbols = new Set(
      priced.filter(({ token }) => isLiquid(liquidity, token.mint)).map(({ asset }) => asset.referenceSymbol),
    );
    const equityOpen = sessionFor("stock", now, holidays).session === "open";
    const due = equitySymbols
      .filter((symbol) => !recentlyMissed(misses, symbol, now))
      .filter((symbol) => needsRefresh(stored.get(symbol), now, equityOpen, liquidSymbols.has(symbol)))
      .sort((a, b) => (stored.get(a)?.fetchedAt ?? 0) - (stored.get(b)?.fetchedAt ?? 0));
    const toFetch = [
      ...due.filter((symbol) => liquidSymbols.has(symbol)).slice(0, MAX_LIQUID_REFERENCE_FETCHES),
      ...due.filter((symbol) => !liquidSymbols.has(symbol)),
    ].slice(0, deps.maxReferenceFetches ?? DEFAULT_MAX_REFERENCE_FETCHES);

    const fetched: StoredReference[] = [];
    let referenceErrors = 0;

    if (metalSymbols.some((symbol) => !stored.has(symbol) || now - stored.get(symbol)!.fetchedAt >= METALS_REFRESH_MS)) {
      try {
        const metals = metalReferences(await deps.coingecko.getExchangeRates(), now);
        for (const symbol of metalSymbols) fetched.push({ ...metals[symbol as "XAU" | "XAG"], fetchedAt: now });
      } catch {
        referenceErrors++;
      }
    }

    // Each logged entry is one Finnhub request (quotes never retry), stamped when it finished, so no 60 second window exceeds the cap.
    const calls = ((await getState<number[]>(db, FINNHUB_CALLS_KEY)) ?? []).filter((at) => clock() - at < 60_000).sort((x, y) => x - y);
    const pastDeadline = (extraMs = 0) => clock() + extraMs - runStartedAt > QUOTE_DEADLINE_MS;
    try {
      for (const symbol of toFetch) {
        while (calls.length > 0 && clock() - calls[0] >= 60_000) calls.shift();
        if (calls.length >= FINNHUB_QUOTES_PER_MINUTE) {
          const waitMs = 60_000 - (clock() - calls[0]) + 25;
          if (pastDeadline(waitMs)) break;
          await new Promise((resolve) => setTimeout(resolve, waitMs));
          calls.shift();
        }
        if (pastDeadline()) break;
        let rateLimited = false;
        try {
          const quote = await deps.finnhub.getQuote(symbol);
          if (quote) fetched.push({ ...quote, fetchedAt: now });
          else misses[symbol] = now;
        } catch (error) {
          referenceErrors++;
          rateLimited = error instanceof HttpError && error.status === 429;
        } finally {
          calls.push(clock());
        }
        if (rateLimited) break;
        if (calls.length % 10 === 0) await setState(db, FINNHUB_CALLS_KEY, calls);
      }
    } finally {
      await setState(db, FINNHUB_CALLS_KEY, calls);
    }

    await upsertReferences(db, fetched);
    for (const quote of fetched) stored.set(quote.symbol, quote);

    let actionable = 0;
    const rows: SnapshotRow[] = [];
    for (const { asset, token } of priced) {
      const snapshot = snapshotToken({
        asset,
        mint: token.mint,
        price: prices.get(token.mint)!,
        previousChange: priceChanges[token.mint],
        session: sessionOf(asset),
        references: stored,
        now,
      });
      priceChanges[token.mint] = snapshot.change;
      if (snapshot.actionable) actionable++;
      rows.push(snapshot.row);
    }

    const snapshots = await insertSnapshots(db, rows);
    await setState(db, "run_index", runIndex + 1);
    await setState(db, "liquidity", liquidity);
    await setState(db, "price_changes", priceChanges);
    await setState(db, "reference_misses", misses);

    return {
      status: "ok",
      runIndex,
      selected: selected.length,
      priced: priced.length,
      coingeckoPriced,
      snapshots,
      referencesFetched: fetched.length,
      referenceErrors,
      actionable,
    };
  } finally {
    await releaseLease(db, LEASE_NAME, deps.holder);
  }
}
