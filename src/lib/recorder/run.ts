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
import type { Asset, GapVerdict, MarketHoliday, ReferenceQuote, SessionState } from "@/lib/domain/types";
import { classifyForeignGap, classifyGap, isForeignListing } from "@/lib/pricing/gap";
import { activeMultiplier } from "@/lib/pricing/units";
import { sessionFor } from "@/lib/session";
import type { CoinGeckoClient } from "@/lib/sources/coingecko/client";
import { metalReferences } from "@/lib/sources/coingecko/rates";
import type { FinnhubClient } from "@/lib/sources/finnhub/client";
import type { JupiterClient } from "@/lib/sources/jupiter/client";
import {
  isLiquid,
  isUsEquitySymbol,
  METAL_SYMBOLS,
  needsRefresh,
  recentlyMissed,
  selectForRun,
  trackedTokens,
  updatePriceChange,
  type PriceChange,
} from "./plan";

export const LEASE_NAME = "recorder";
export const LEASE_TTL_MS = 120_000;
export const HOLIDAYS_REFRESH_MS = 12 * 60 * 60 * 1000;
export const METALS_REFRESH_MS = 4 * 60 * 1000;
export const DEFAULT_MAX_REFERENCE_FETCHES = 25;

export interface RecorderDeps {
  db: Sql;
  registry: Asset[];
  jupiter: Pick<JupiterClient, "getPrices">;
  finnhub: Pick<FinnhubClient, "getQuote" | "getHolidays">;
  coingecko: Pick<CoinGeckoClient, "getExchangeRates">;
  holder: string;
  maxReferenceFetches?: number;
}

export type RecorderResult =
  | { status: "locked" }
  | {
      status: "ok";
      runIndex: number;
      selected: number;
      priced: number;
      snapshots: number;
      referencesFetched: number;
      referenceErrors: number;
      actionable: number;
    };

interface HolidayState {
  fetchedAt: number;
  holidays: MarketHoliday[];
}

export function equityReferenceOf(asset: Asset): string | null {
  if (asset.assetClass === "commodity") return null;
  return isUsEquitySymbol(asset.referenceSymbol) ? asset.referenceSymbol : null;
}

const MAX_CLOCK_SKEW_MS = 5 * 60 * 1000;

export function foreignReferenceOf(asset: Asset, stock: { price: number; observedAt: number } | null, now: number): ReferenceQuote | null {
  if (asset.assetClass === "commodity" || !isForeignListing(asset.referenceSymbol) || !stock) return null;
  if (!(stock.price > 0) || !Number.isFinite(stock.observedAt) || stock.observedAt > now + MAX_CLOCK_SKEW_MS) return null;
  return { symbol: asset.referenceSymbol, price: stock.price, open: null, previousClose: null, observedAt: stock.observedAt, source: "jupiter" };
}

export function metalReferenceOf(asset: Asset): string | null {
  if (asset.assetClass !== "commodity") return null;
  return asset.referenceSymbol !== null && METAL_SYMBOLS.has(asset.referenceSymbol) ? asset.referenceSymbol : null;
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

function toSnapshot(input: {
  now: number;
  mint: string;
  rwaId: string;
  price: number;
  multiplier: number | null;
  liquidityUsd: number | null;
  stockRefPrice: number | null;
  session: SessionState;
  reference: ReferenceQuote | null;
  verdict: GapVerdict | null;
}): SnapshotRow {
  const { verdict, reference, session } = input;
  return {
    observedAt: input.now,
    mint: input.mint,
    rwaId: input.rwaId,
    tokenPriceUsd: input.price,
    multiplier: input.multiplier,
    liquidityUsd: input.liquidityUsd,
    stockRefPrice: input.stockRefPrice,
    referenceSymbol: reference?.symbol ?? null,
    referencePrice: reference?.price ?? null,
    referenceObservedAt: reference?.observedAt ?? null,
    referenceSource: reference?.source ?? null,
    referenceOpen: reference?.open ?? null,
    referencePreviousClose: reference?.previousClose ?? null,
    session: session.session,
    closedReason: session.closedReason,
    gapPct: verdict?.gapPct ?? null,
    verdict: verdict?.kind ?? null,
    driftReason: verdict?.kind === "drift" ? verdict.reason : null,
  };
}

export async function runRecorder(deps: RecorderDeps, now: number): Promise<RecorderResult> {
  const { db } = deps;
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

    const selected = selectForRun(trackedTokens(deps.registry), liquidity, runIndex);
    const prices = await deps.jupiter.getPrices(
      selected.map(({ token }) => token.mint),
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

    for (const { token } of selected) liquidity[token.mint] = prices.get(token.mint)?.token.liquidityUsd ?? 0;

    const priced = selected.filter(({ token }) => prices.has(token.mint));
    const equitySymbols = [...new Set(priced.map(({ asset }) => equityReferenceOf(asset)).filter((s): s is string => s !== null))];
    const metalSymbols = [...new Set(priced.map(({ asset }) => metalReferenceOf(asset)).filter((s): s is string => s !== null))];
    const stored = await getReferences(db, [...equitySymbols, ...metalSymbols]);

    const liquidSymbols = new Set(
      priced.filter(({ token }) => isLiquid(liquidity, token.mint)).map(({ asset }) => asset.referenceSymbol),
    );
    const equityOpen = sessionFor("stock", now, holidays).session === "open";
    const toFetch = equitySymbols
      .filter((symbol) => !recentlyMissed(misses, symbol, now))
      .filter((symbol) => needsRefresh(stored.get(symbol), now, equityOpen, liquidSymbols.has(symbol)))
      .sort((a, b) => Number(liquidSymbols.has(b)) - Number(liquidSymbols.has(a)))
      .slice(0, deps.maxReferenceFetches ?? DEFAULT_MAX_REFERENCE_FETCHES);

    const fetched: StoredReference[] = [];
    let referenceErrors = 0;
    for (const symbol of toFetch) {
      try {
        const quote = await deps.finnhub.getQuote(symbol);
        if (quote) fetched.push({ ...quote, fetchedAt: now });
        else misses[symbol] = now;
      } catch {
        referenceErrors++;
        break;
      }
    }

    if (metalSymbols.some((symbol) => !stored.has(symbol) || now - stored.get(symbol)!.fetchedAt >= METALS_REFRESH_MS)) {
      try {
        const metals = metalReferences(await deps.coingecko.getExchangeRates(), now);
        for (const symbol of metalSymbols) fetched.push({ ...metals[symbol as "XAU" | "XAG"], fetchedAt: now });
      } catch {
        referenceErrors++;
      }
    }

    await upsertReferences(db, fetched);
    for (const quote of fetched) stored.set(quote.symbol, quote);

    let actionable = 0;
    const rows: SnapshotRow[] = [];
    for (const { asset, token } of priced) {
      const price = prices.get(token.mint)!;
      const change = updatePriceChange(priceChanges[token.mint], price.token.pricePerShareUsd, now);
      priceChanges[token.mint] = change;
      const session = sessionOf(asset);
      const symbol = equityReferenceOf(asset) ?? metalReferenceOf(asset);
      const foreign = symbol ? null : foreignReferenceOf(asset, price.stockReference, now);
      const reference = symbol ? (stored.get(symbol) ?? null) : foreign;

      let verdict: GapVerdict | null = null;
      if (reference) {
        try {
          verdict = foreign
            ? classifyForeignGap({ tokenPricePerShareUsd: price.token.pricePerShareUsd, tokenObservedAt: change.changedAt, reference, now })
            : classifyGap({ tokenPricePerShareUsd: price.token.pricePerShareUsd, tokenObservedAt: change.changedAt, reference, session, now });
        } catch {
          verdict = null;
        }
      }
      if (verdict?.actionable) actionable++;

      rows.push(
        toSnapshot({
          now,
          mint: token.mint,
          rwaId: asset.rwaId,
          price: price.token.pricePerShareUsd,
          multiplier: price.token.multiplier ? activeMultiplier(price.token.multiplier, now) : null,
          liquidityUsd: price.token.liquidityUsd,
          stockRefPrice: price.stockReference?.price ?? null,
          session,
          reference,
          verdict,
        }),
      );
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
      snapshots,
      referencesFetched: fetched.length,
      referenceErrors,
      actionable,
    };
  } finally {
    await releaseLease(db, LEASE_NAME, deps.holder);
  }
}
