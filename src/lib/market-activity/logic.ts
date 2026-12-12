import type { HoldersChartRow, OhlcvRow, OnchainTrade, TopHolders } from "@/lib/sources/coingecko/onchain";
import type { Candle, HolderCountPoint, HolderRow, PriceUnit, TapeTrade, TokenRef } from "./types";

export const HOUR_MS = 3_600_000;
export const SCALE_TOLERANCE = 0.08;
const NEAR_ONE_MULTIPLIER = 0.01;
const TX_SIGNATURE = /^[1-9A-HJ-NP-Za-km-z]{64,90}$/;

export type ScaleMode = "none" | "multiplier";

export interface PriceSnapshot {
  tokenPriceUsd: number;
  multiplier: number | null;
}

export interface MultiplierPoint {
  t: number;
  multiplier: number;
}

const positive = (v: number | null | undefined): v is number => typeof v === "number" && Number.isFinite(v) && v > 0;

export function resolveScaleMode(coinGeckoPrice: number | null, snapshot: PriceSnapshot | null): ScaleMode | null {
  if (!positive(coinGeckoPrice) || !snapshot || !positive(snapshot.tokenPriceUsd)) return null;
  const multiplier = snapshot.multiplier ?? 1;
  if (!positive(multiplier)) return null;
  const ratio = coinGeckoPrice / snapshot.tokenPriceUsd;
  const tolerance = Math.log(1 + SCALE_TOLERANCE);
  const offNone = Math.abs(Math.log(ratio));
  const offMultiplier = Math.abs(Math.log(ratio / multiplier));
  const fitsNone = offNone <= tolerance;
  const fitsMultiplier = offMultiplier <= tolerance;
  if (fitsNone && fitsMultiplier) {
    if (Math.abs(Math.log(multiplier)) > NEAR_ONE_MULTIPLIER) return null;
    return offNone <= offMultiplier ? "none" : "multiplier";
  }
  if (fitsNone) return "none";
  if (fitsMultiplier) return "multiplier";
  return null;
}

export function multiplierAt(history: MultiplierPoint[], t: number, fallback: number): number {
  let found: number | null = null;
  for (const point of history) {
    if (point.t > t) break;
    found = point.multiplier;
  }
  return found ?? history[0]?.multiplier ?? fallback;
}

export function toUnit(price: number, mode: ScaleMode | null, multiplier: number): { price: number; unit: PriceUnit } {
  if (mode === "multiplier") return { price: price / multiplier, unit: "share" };
  return { price, unit: mode === "none" ? "share" : "token" };
}

export interface ParsedTrade extends Omit<TapeTrade, "price" | "unit"> {
  tokenPriceUsd: number | null;
}

export function parseTrades(raw: OnchainTrade[], token: TokenRef): ParsedTrade[] {
  const out: ParsedTrade[] = [];
  for (const { id, attributes: a } of raw) {
    if (a.is_anomalous) continue;
    const bought = a.to_token_address === token.mint;
    if (!bought && a.from_token_address !== token.mint) continue;
    const t = Date.parse(a.block_timestamp);
    const sizeUsd = Number(a.volume_in_usd);
    if (!Number.isFinite(t) || !Number.isFinite(sizeUsd) || sizeUsd < 0 || !TX_SIGNATURE.test(a.tx_hash)) continue;
    const price = Number(bought ? a.price_to_in_usd : a.price_from_in_usd);
    out.push({
      id,
      t,
      side: bought ? "buy" : "sell",
      sizeUsd,
      tokenPriceUsd: positive(price) ? price : null,
      mint: token.mint,
      symbol: token.symbol,
      issuerName: token.issuerName,
      dex: a.pool_dex ?? null,
      txHash: a.tx_hash,
    });
  }
  return out;
}

export function latestTradePrice(trades: ParsedTrade[]): number | null {
  let best: ParsedTrade | null = null;
  for (const trade of trades) if (trade.tokenPriceUsd !== null && (!best || trade.t > best.t)) best = trade;
  return best?.tokenPriceUsd ?? null;
}

export function priceTrades(trades: ParsedTrade[], mode: ScaleMode | null, multiplier: number): TapeTrade[] {
  return trades.map(({ tokenPriceUsd, ...rest }) => {
    if (tokenPriceUsd === null) return { ...rest, price: null, unit: mode ? "share" : "token" };
    return { ...rest, ...toUnit(tokenPriceUsd, mode, multiplier) };
  });
}

export function mergeTape(lists: TapeTrade[][], limit: number): TapeTrade[] {
  const seen = new Set<string>();
  const all: TapeTrade[] = [];
  for (const trade of lists.flat()) {
    const key = `${trade.mint}:${trade.id}`;
    if (seen.has(key)) continue;
    seen.add(key);
    all.push(trade);
  }
  return all.sort((a, b) => b.t - a.t || a.id.localeCompare(b.id)).slice(0, limit);
}

export function toCandles(rows: OhlcvRow[]): Candle[] {
  const byTime = new Map<number, Candle>();
  for (const [seconds, o, h, l, c, v] of rows) {
    if (!Number.isFinite(seconds) || ![o, h, l, c].every(positive) || h < l || !Number.isFinite(v) || v < 0) continue;
    byTime.set(seconds * 1000, { t: seconds * 1000, o, h, l, c, v });
  }
  return [...byTime.values()].sort((a, b) => a.t - b.t);
}

export function scaleCandles(candles: Candle[], mode: ScaleMode | null, history: MultiplierPoint[], fallback: number, stepMs = HOUR_MS): Candle[] {
  if (mode !== "multiplier") return candles;
  return candles.map((candle) => {
    const m = multiplierAt(history, candle.t + stepMs - 1, fallback);
    return { ...candle, o: candle.o / m, h: candle.h / m, l: candle.l / m, c: candle.c / m };
  });
}

export function parseHolders(top: TopHolders, limit = 10): HolderRow[] {
  return top.holders
    .map((holder) => {
      const pct = Number(holder.percentage);
      const value = Number(holder.value);
      return { rank: holder.rank, address: holder.address, label: holder.label ?? null, pct, valueUsd: Number.isFinite(value) && value >= 0 ? value : null };
    })
    .filter((holder) => Number.isFinite(holder.pct) && holder.pct >= 0 && holder.pct <= 100)
    .sort((a, b) => a.rank - b.rank)
    .slice(0, limit);
}

export function topShare(holders: HolderRow[], n = 10): number | null {
  if (holders.length === 0) return null;
  return Math.min(100, holders.slice(0, n).reduce((sum, holder) => sum + holder.pct, 0));
}

export function hourlyHolderCounts(rows: HoldersChartRow[]): HolderCountPoint[] {
  const byHour = new Map<number, HolderCountPoint>();
  const parsed = rows
    .map(([iso, count]) => ({ t: Date.parse(iso), count }))
    .filter((p) => Number.isFinite(p.t) && Number.isInteger(p.count) && p.count >= 0)
    .sort((a, b) => a.t - b.t);
  for (const point of parsed) byHour.set(Math.floor(point.t / HOUR_MS), point);
  return [...byHour.values()];
}
