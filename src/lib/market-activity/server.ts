import registry from "@/data/registry.json";
import { chooseHeadlineToken } from "@/components/asset/asset-logic";
import { sql, type Sql } from "@/lib/db/client";
import { type AssetTokenView, getAsset } from "@/lib/queries/asset";
import { HttpError } from "@/lib/sources/http";
import { type OnchainClient, onchainClient } from "@/lib/sources/coingecko/onchain";
import { createTtlCache } from "./cache";
import {
  HOUR_MS,
  hourlyHolderCounts,
  latestTradePrice,
  mergeTape,
  type MultiplierPoint,
  parseHolders,
  parseTrades,
  priceTrades,
  resolveScaleMode,
  scaleCandles,
  toCandles,
  topShare,
} from "./logic";
import type { ActivityResponse, CandleSection, HolderSection, ReferencePoint, TapeSection, TokenRef } from "./types";

export const CANDLE_HOURS = 72;
const TAPE_TOKENS = 3;
const TRADES_PER_TOKEN = 25;
const TAPE_LIMIT = 40;

const REGISTRY_MINTS = new Map(registry.flatMap((asset) => asset.tokens.map((token) => [token.mint, asset.rwaId] as const)));
export const REGISTRY_RWA_IDS = new Set(registry.map((asset) => asset.rwaId));

export interface HourlySnapshot {
  mint: string;
  t: number;
  multiplier: number | null;
  referencePrice: number | null;
  open: boolean;
}

export interface ActivityContext {
  referenceSymbol: string | null;
  tokens: AssetTokenView[];
  headline: AssetTokenView | null;
  hourly: HourlySnapshot[];
}

export interface ActivityDeps {
  client: Pick<OnchainClient, "getTokenTrades" | "getTokenOhlcv" | "getTokenTopHolders" | "getTokenHoldersChart">;
  loadContext(rwaId: string): Promise<ActivityContext | null>;
  now(): number;
}

const refOf = (token: AssetTokenView): TokenRef => ({ mint: token.mint, symbol: token.symbol, issuerName: token.issuerName });
const isForbidden = (error: unknown) => error instanceof HttpError && (error.status === 401 || error.status === 403);

function multiplierHistory(hourly: HourlySnapshot[], mint: string): MultiplierPoint[] {
  return hourly
    .filter((row) => row.mint === mint && row.multiplier !== null && row.multiplier > 0)
    .map((row) => ({ t: row.t, multiplier: row.multiplier! }))
    .sort((a, b) => a.t - b.t);
}

export function tapeTokens(context: ActivityContext): AssetTokenView[] {
  const recorded = context.tokens.filter((token) => token.latest !== null);
  const ordered = context.headline ? [context.headline, ...recorded.filter((token) => token.mint !== context.headline!.mint)] : recorded;
  return ordered.slice(0, TAPE_TOKENS);
}

export async function buildTape(deps: ActivityDeps, context: ActivityContext): Promise<TapeSection> {
  const tokens = tapeTokens(context);
  if (tokens.length === 0) return { status: "unavailable" };
  const settled = await Promise.allSettled(tokens.map((token) => deps.client.getTokenTrades(token.mint, { perPage: TRADES_PER_TOKEN })));
  if (settled.every((result) => result.status === "rejected")) {
    return settled.every((result) => isForbidden((result as PromiseRejectedResult).reason)) ? { status: "unsupported" } : { status: "unavailable" };
  }
  const lists = tokens.map((token, index) => {
    const result = settled[index];
    if (result.status === "rejected") return [];
    const parsed = parseTrades(result.value, refOf(token));
    const latest = token.latest ? { tokenPriceUsd: token.latest.tokenPriceUsd, multiplier: token.latest.multiplier } : null;
    const mode = resolveScaleMode(latestTradePrice(parsed), latest);
    return priceTrades(parsed, mode, token.latest?.multiplier ?? 1);
  });
  return { status: "ok", trades: mergeTape(lists, TAPE_LIMIT), tokens: tokens.map(refOf) };
}

export async function buildCandles(deps: ActivityDeps, context: ActivityContext): Promise<CandleSection> {
  const head = context.headline;
  if (!head) return { status: "unavailable" };
  let rows;
  try {
    rows = await deps.client.getTokenOhlcv(head.mint, "hour", { limit: CANDLE_HOURS });
  } catch (error) {
    return isForbidden(error) ? { status: "unsupported" } : { status: "unavailable" };
  }
  const raw = toCandles(rows);
  if (raw.length === 0) return { status: "unavailable" };
  const latest = head.latest ? { tokenPriceUsd: head.latest.tokenPriceUsd, multiplier: head.latest.multiplier } : null;
  const mode = resolveScaleMode(raw[raw.length - 1].c, latest);
  const candles = scaleCandles(raw, mode, multiplierHistory(context.hourly, head.mint), head.latest?.multiplier ?? 1);
  const from = candles[0].t;
  const reference: ReferencePoint[] =
    mode === null
      ? []
      : context.hourly
          .filter((row) => row.mint === head.mint && row.referencePrice !== null && row.referencePrice > 0 && row.t >= from)
          .map((row) => ({ t: row.t, price: row.referencePrice!, open: row.open }))
          .sort((a, b) => a.t - b.t);
  return {
    status: "ok",
    token: refOf(head),
    unit: mode === null ? "token" : "share",
    candles,
    reference,
    referenceLabel: reference.length > 0 ? context.referenceSymbol : null,
  };
}

export async function buildHolders(deps: ActivityDeps, context: ActivityContext): Promise<HolderSection> {
  const head = context.headline;
  if (!head) return { status: "unavailable" };
  const [top, chart] = await Promise.allSettled([deps.client.getTokenTopHolders(head.mint, 10), deps.client.getTokenHoldersChart(head.mint, "7")]);
  if (top.status === "rejected" && chart.status === "rejected") {
    return isForbidden(top.reason) && isForbidden(chart.reason) ? { status: "unsupported" } : { status: "unavailable" };
  }
  const holders = top.status === "fulfilled" ? parseHolders(top.value) : [];
  const points = chart.status === "fulfilled" ? hourlyHolderCounts(chart.value) : [];
  const updated = top.status === "fulfilled" && top.value.last_updated_at ? Date.parse(top.value.last_updated_at) : Number.NaN;
  if (holders.length === 0 && points.length === 0) return { status: "unavailable" };
  return {
    status: "ok",
    token: refOf(head),
    count: points.at(-1)?.count ?? null,
    countChange: points.length > 1 ? points.at(-1)!.count - points[0].count : null,
    top10Pct: topShare(holders),
    top: holders,
    chart: points,
    updatedAt: Number.isFinite(updated) ? updated : null,
  };
}

async function hourlySnapshots(db: Sql, rwaId: string, now: number): Promise<HourlySnapshot[]> {
  const since = new Date(now - (CANDLE_HOURS + 1) * HOUR_MS);
  const rows = await db<{ mint: string; hour: Date; multiplier: number | null; reference_price: number | null; session: string }[]>`
    SELECT DISTINCT ON (mint, date_trunc('hour', observed_at))
      mint, date_trunc('hour', observed_at) AS hour, multiplier, reference_price, session
    FROM snapshots
    WHERE rwa_id = ${rwaId} AND observed_at >= ${since}
    ORDER BY mint, date_trunc('hour', observed_at), observed_at DESC`;
  return rows.map((row) => ({
    mint: row.mint,
    t: row.hour.getTime(),
    multiplier: row.multiplier,
    referencePrice: row.reference_price,
    open: row.session === "open",
  }));
}

export async function loadActivityContext(rwaId: string, now: number): Promise<ActivityContext | null> {
  const db = sql();
  const found = await getAsset(db, rwaId);
  if (!found) return null;
  const tokens = found.tokens.filter((token) => REGISTRY_MINTS.get(token.mint) === rwaId);
  const hourly = await hourlySnapshots(db, rwaId, now);
  return { referenceSymbol: found.asset.referenceSymbol, tokens, headline: chooseHeadlineToken(tokens), hourly };
}

const contextCache = createTtlCache<ActivityContext | null>(30_000);
const usable = (section: { status: string }) => section.status !== "unavailable";
const tapeCache = createTtlCache<TapeSection>(30_000, 200, Date.now, usable);
const candleCache = createTtlCache<CandleSection>(5 * 60_000, 200, Date.now, usable);
const holderCache = createTtlCache<HolderSection>(10 * 60_000, 200, Date.now, usable);

const defaultDeps: ActivityDeps = {
  get client() {
    return onchainClient();
  },
  loadContext: (rwaId) => contextCache.get(rwaId, () => loadActivityContext(rwaId, Date.now())),
  now: Date.now,
};

export async function getActivity(rwaId: string, deps: ActivityDeps = defaultDeps): Promise<ActivityResponse | null> {
  const context = await deps.loadContext(rwaId);
  if (!context) return null;
  const [tape, candles, holders] = await Promise.all([
    tapeCache.get(rwaId, () => buildTape(deps, context)),
    candleCache.get(rwaId, () => buildCandles(deps, context)),
    holderCache.get(rwaId, () => buildHolders(deps, context)),
  ]);
  return { asOf: deps.now(), tape, candles, holders };
}
