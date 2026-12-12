import { getReferences, getState, type StoredReference } from "@/lib/db/repo";
import { DEFAULT_MAX_TOKEN_AGE_MS } from "@/lib/pricing/gap";
import type { Sql } from "@/lib/db/client";
import type { Asset, DriftReason, MarketHoliday } from "@/lib/domain/types";
import { createTtlCache } from "@/lib/market-activity/cache";
import type { PriceChange } from "@/lib/recorder/plan";
import { equityReferenceOf, metalReferenceOf, snapshotToken, type TokenSnapshot } from "@/lib/recorder/snapshot";
import { sessionFor } from "@/lib/session";
import { type JupiterClient, PRICE_BATCH_SIZE, type PriceResult } from "@/lib/sources/jupiter/client";

export const LIVE_TTL_MS = 3_000;
export const MAX_LIVE_MINTS = 100;

export interface LivePrice {
  perShare: number | null;
  gapPct: number | null;
  tradable: boolean | null;
  driftReason: DriftReason | null;
  referencePrice: number | null;
}

export interface LivePrices {
  at: number;
  prices: Record<string, LivePrice>;
}

export interface LiveContext {
  holidays: MarketHoliday[] | null;
  priceChanges: Record<string, PriceChange>;
  references: ReadonlyMap<string, StoredReference>;
  lastSeen: ReadonlyMap<string, number>;
}

export interface CallBudget {
  take(): boolean;
}

export class BudgetExhaustedError extends Error {
  constructor() {
    super("Live price budget exhausted");
    this.name = "BudgetExhaustedError";
  }
}

export interface LivePriceDeps {
  registry: Asset[];
  jupiter: Pick<JupiterClient, "getPrices">;
  loadContext: (symbols: string[], now: number) => Promise<LiveContext>;
  budget: CallBudget;
  ttlMs?: number;
  clock?: () => number;
}

const EMPTY: LivePrice = { perShare: null, gapPct: null, tradable: null, driftReason: null, referencePrice: null };

export async function loadLiveContext(db: Sql, symbols: string[], now: number): Promise<LiveContext> {
  const [holidays, priceChanges, references, seen] = await Promise.all([
    getState<{ holidays: MarketHoliday[] }>(db, "holidays"),
    getState<Record<string, PriceChange>>(db, "price_changes"),
    getReferences(db, symbols),
    db<{ mint: string; seen: Date }[]>`
      SELECT mint, max(observed_at) AS seen FROM snapshots WHERE observed_at >= ${new Date(now - DEFAULT_MAX_TOKEN_AGE_MS)} GROUP BY mint`,
  ]);
  return {
    holidays: holidays?.holidays ?? null,
    priceChanges: priceChanges ?? {},
    references,
    lastSeen: new Map(seen.map((row) => [row.mint, row.seen.getTime()])),
  };
}

export function createLivePrices(deps: LivePriceDeps) {
  const clock = deps.clock ?? Date.now;
  const ttlMs = deps.ttlMs ?? LIVE_TTL_MS;
  const assetByMint = new Map(deps.registry.flatMap((asset) => asset.tokens.map((token) => [token.mint, asset] as const)));
  const symbols = [...new Set(deps.registry.map((asset) => equityReferenceOf(asset) ?? metalReferenceOf(asset)).filter((s): s is string => s !== null))];
  const priceCache = createTtlCache<PriceResult | null>(ttlMs, assetByMint.size + 1, clock);
  const contextCache = createTtlCache<LiveContext>(ttlMs, 1, clock);

  function fetchMissing(mints: string[]): Map<string, Promise<PriceResult | null>> {
    const out = new Map<string, Promise<PriceResult | null>>();
    for (let i = 0; i < mints.length; i += PRICE_BATCH_SIZE) {
      const chunk = mints.slice(i, i + PRICE_BATCH_SIZE);
      const call: Promise<Map<string, PriceResult>> = deps.budget.take() ? deps.jupiter.getPrices(chunk, clock()) : Promise.reject(new BudgetExhaustedError());
      call.catch(() => undefined);
      for (const mint of chunk) out.set(mint, call.then((map) => map.get(mint) ?? null));
    }
    return out;
  }

  async function pricesFor(mints: string[]): Promise<(PriceResult | null)[]> {
    const missing: string[] = [];
    let batch: Promise<Map<string, Promise<PriceResult | null>>> | null = null;
    const load = (mint: string) => {
      missing.push(mint);
      batch ??= Promise.resolve().then(() => fetchMissing(missing));
      return batch.then((map) => map.get(mint)!);
    };
    const settled = await Promise.allSettled(mints.map((mint) => priceCache.get(mint, () => load(mint))));
    const failure = settled.find((result) => result.status === "rejected" && !(result.reason instanceof BudgetExhaustedError));
    if (failure?.status === "rejected") throw failure.reason;
    return settled.map((result) => (result.status === "fulfilled" ? result.value : null));
  }

  return {
    isKnown: (mint: string) => assetByMint.has(mint),
    async get(mints: string[]): Promise<LivePrices> {
      const unique = [...new Set(mints)];
      const [prices, context] = await Promise.all([pricesFor(unique), contextCache.get("context", () => deps.loadContext(symbols, clock()))]);
      const now = clock();
      const out: Record<string, LivePrice> = {};
      unique.forEach((mint, index) => {
        const asset = assetByMint.get(mint);
        const price = prices[index];
        if (!asset || !price) {
          out[mint] = EMPTY;
          return;
        }
        if (!context.holidays) {
          out[mint] = { ...EMPTY, perShare: price.token.pricePerShareUsd };
          return;
        }
        let row: TokenSnapshot["row"];
        try {
          row = snapshotToken({
            asset,
            mint,
            price,
            previousChange: context.priceChanges[mint],
            session: sessionFor(asset.assetClass, now, context.holidays),
            references: context.references,
            now,
          }).row;
        } catch {
          out[mint] = EMPTY;
          return;
        }
        // The recorder visits illiquid mints about hourly, so a price change seen here may be old; without a recent recorder observation a premium is not confirmed tradable.
        const seen = context.lastSeen.get(mint);
        const unconfirmed = row.verdict === "premium" && (seen === undefined || now - seen > DEFAULT_MAX_TOKEN_AGE_MS);
        out[mint] = {
          perShare: row.tokenPriceUsd,
          gapPct: row.gapPct,
          tradable: row.verdict === null || unconfirmed ? null : row.verdict === "premium",
          driftReason: row.driftReason,
          referencePrice: row.gapPct === null ? null : row.referencePrice,
        };
      });
      return { at: now, prices: out };
    },
  };
}
