import { rawToUiAmount } from "@/lib/pricing/units";
import type { TradeSide } from "./types";

export const COMPARE_USDC_DECIMALS = 6;

export interface IssuerQuoteInput {
  mint: string;
  symbol: string;
  issuerName: string;
  liquidityUsd: number | null;
  result: { ok: true; pricePerShareUsd: number; feeBps: number; router: string } | { ok: false; reason: string };
}

export type CompareRow =
  | {
      status: "ok";
      mint: string;
      symbol: string;
      issuerName: string;
      liquidityUsd: number | null;
      pricePerShareUsd: number;
      gapPct: number | null;
      costVsBestBps: number;
      best: boolean;
      feeBps: number;
      router: string;
    }
  | { status: "error"; mint: string; symbol: string; issuerName: string; liquidityUsd: number | null; reason: string };

export interface ExecutionAmounts {
  side: TradeSide;
  inAmountRaw: string;
  outAmountRaw: string;
  tokenDecimals: number;
  tokenMultiplier: number;
  usdcUsd: number;
}

export function executionPricePerShare({ side, inAmountRaw, outAmountRaw, tokenDecimals, tokenMultiplier, usdcUsd }: ExecutionAmounts): number | null {
  const [usdcRaw, tokenRaw] = side === "buy" ? [inAmountRaw, outAmountRaw] : [outAmountRaw, inAmountRaw];
  const usdc = rawToUiAmount(usdcRaw, COMPARE_USDC_DECIMALS);
  const shares = rawToUiAmount(tokenRaw, tokenDecimals, tokenMultiplier);
  if (!(usdc > 0) || !(shares > 0) || !(usdcUsd > 0)) return null;
  const price = (usdc * usdcUsd) / shares;
  return Number.isFinite(price) ? price : null;
}

export function costVsBestBps(side: TradeSide, price: number, best: number): number {
  const bps = side === "buy" ? (price / best - 1) * 10_000 : (1 - price / best) * 10_000;
  return Math.max(0, bps);
}

export function gapVsReference(price: number, referencePrice: number | null): number | null {
  if (referencePrice === null || !(referencePrice > 0)) return null;
  return (price / referencePrice - 1) * 100;
}

const byLiquidity = (a: { liquidityUsd: number | null }, b: { liquidityUsd: number | null }) => (b.liquidityUsd ?? -1) - (a.liquidityUsd ?? -1);

export function rankIssuers(side: TradeSide, inputs: readonly IssuerQuoteInput[], referencePrice: number | null): CompareRow[] {
  const priced = inputs.flatMap((input) =>
    input.result.ok && input.result.pricePerShareUsd > 0 && Number.isFinite(input.result.pricePerShareUsd) ? [{ input, result: input.result }] : [],
  );
  priced.sort((a, b) => {
    const diff = side === "buy" ? a.result.pricePerShareUsd - b.result.pricePerShareUsd : b.result.pricePerShareUsd - a.result.pricePerShareUsd;
    return diff !== 0 ? diff : byLiquidity(a.input, b.input);
  });
  const best = priced[0]?.result.pricePerShareUsd ?? null;
  const ok: CompareRow[] = priced.map(({ input, result }, index) => ({
    status: "ok",
    mint: input.mint,
    symbol: input.symbol,
    issuerName: input.issuerName,
    liquidityUsd: input.liquidityUsd,
    pricePerShareUsd: result.pricePerShareUsd,
    gapPct: gapVsReference(result.pricePerShareUsd, referencePrice),
    costVsBestBps: best === null ? 0 : costVsBestBps(side, result.pricePerShareUsd, best),
    best: index === 0,
    feeBps: result.feeBps,
    router: result.router,
  }));
  const failed: CompareRow[] = inputs
    .filter((input) => !priced.some((entry) => entry.input === input))
    .sort(byLiquidity)
    .map((input) => ({
      status: "error",
      mint: input.mint,
      symbol: input.symbol,
      issuerName: input.issuerName,
      liquidityUsd: input.liquidityUsd,
      reason: input.result.ok ? "No usable price" : input.result.reason,
    }));
  return [...ok, ...failed];
}

export interface BetterIssuer {
  mint: string;
  issuerName: string;
  symbol: string;
  savingsBps: number | null;
}

export const MIN_HINT_BPS = 3;

export function betterIssuerFor(rows: readonly CompareRow[], mint: string): BetterIssuer | null {
  const best = rows[0];
  if (!best || best.status !== "ok" || best.mint === mint) return null;
  const current = rows.find((row) => row.mint === mint);
  if (!current) return null;
  if (current.status === "error") return { mint: best.mint, issuerName: best.issuerName, symbol: best.symbol, savingsBps: null };
  if (current.costVsBestBps < MIN_HINT_BPS) return null;
  return { mint: best.mint, issuerName: best.issuerName, symbol: best.symbol, savingsBps: current.costVsBestBps };
}
