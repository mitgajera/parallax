import type { LadderPoint } from "@/lib/domain/types";

export interface EdgeBreakdown {
  side: "buy_token" | "sell_token";
  grossPct: number;
  entryCostPct: number;
  exitCostPct: number;
  netPct: number;
}

function assertPositive(name: string, value: number): void {
  if (!Number.isFinite(value) || value <= 0) throw new RangeError(`Invalid ${name}: ${value}`);
}

function sortedLadder(ladder: LadderPoint[]): LadderPoint[] {
  for (const point of ladder) {
    assertPositive("ladder size", point.sizeUsd);
    assertPositive("ladder price", point.effectivePricePerShareUsd);
  }
  return [...ladder].sort((a, b) => a.sizeUsd - b.sizeUsd);
}

function bestPrice(ladder: LadderPoint[]): number | null {
  const sorted = sortedLadder(ladder);
  return sorted.length === 0 ? null : sorted[0].effectivePricePerShareUsd;
}

export function effectivePriceAt(ladder: LadderPoint[], sizeUsd: number): number | null {
  assertPositive("size", sizeUsd);
  const sorted = sortedLadder(ladder);
  if (sorted.length === 0) return null;
  const exact = sorted.find((point) => point.sizeUsd === sizeUsd);
  if (exact) return exact.effectivePricePerShareUsd;
  for (let i = 1; i < sorted.length; i++) {
    const lower = sorted[i - 1];
    const upper = sorted[i];
    if (sizeUsd > lower.sizeUsd && sizeUsd < upper.sizeUsd) {
      const t = (sizeUsd - lower.sizeUsd) / (upper.sizeUsd - lower.sizeUsd);
      return lower.effectivePricePerShareUsd + t * (upper.effectivePricePerShareUsd - lower.effectivePricePerShareUsd);
    }
  }
  return null;
}

export function tokenVsRealEdge(input: {
  referencePrice: number;
  buyLadder: LadderPoint[];
  sellLadder: LadderPoint[];
  sizeUsd: number;
}): EdgeBreakdown | null {
  const { referencePrice, buyLadder, sellLadder, sizeUsd } = input;
  assertPositive("reference price", referencePrice);
  const buyBest = bestPrice(buyLadder);
  const sellBest = bestPrice(sellLadder);
  const buyEff = effectivePriceAt(buyLadder, sizeUsd);
  const sellEff = effectivePriceAt(sellLadder, sizeUsd);
  if (buyBest === null || sellBest === null || buyEff === null || sellEff === null) return null;

  if (sellBest > buyBest) return null;

  // Costs are measured from the mid, so fees and spread are charged on both legs: when the
  // token converges, its mid reaches the reference, not its bid or ask.
  const mid = (buyBest + sellBest) / 2;
  const buyCostPct = (buyEff / mid - 1) * 100;
  const sellCostPct = (1 - sellEff / mid) * 100;

  if (mid < referencePrice) {
    const exitPrice = (referencePrice * sellEff) / mid;
    return {
      side: "buy_token",
      grossPct: (referencePrice / mid - 1) * 100,
      entryCostPct: buyCostPct,
      exitCostPct: sellCostPct,
      netPct: (exitPrice / buyEff - 1) * 100,
    };
  }
  if (mid > referencePrice) {
    const rebuyPrice = (referencePrice * buyEff) / mid;
    return {
      side: "sell_token",
      grossPct: (mid / referencePrice - 1) * 100,
      entryCostPct: sellCostPct,
      exitCostPct: buyCostPct,
      netPct: (sellEff / rebuyPrice - 1) * 100,
    };
  }
  return null;
}

export function maxSizeForEdge(points: Array<{ sizeUsd: number; netPct: number }>, minNetPct: number): number | null {
  if (!Number.isFinite(minNetPct)) throw new RangeError(`Invalid minNetPct: ${minNetPct}`);
  for (const point of points) {
    assertPositive("size", point.sizeUsd);
    if (!Number.isFinite(point.netPct)) throw new RangeError(`Invalid netPct: ${point.netPct}`);
  }
  const sorted = [...points].sort((a, b) => a.sizeUsd - b.sizeUsd);
  let reached: number | null = null;
  for (const point of sorted) {
    if (point.netPct < minNetPct) break;
    reached = point.sizeUsd;
  }
  return reached;
}

export function switchEdgePct(sharesIn: number, sharesOut: number): number {
  assertPositive("sharesIn", sharesIn);
  if (!Number.isFinite(sharesOut) || sharesOut < 0) throw new RangeError(`Invalid sharesOut: ${sharesOut}`);
  return (sharesOut / sharesIn - 1) * 100;
}
