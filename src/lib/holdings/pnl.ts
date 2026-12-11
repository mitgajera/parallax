export interface Fill {
  side: "buy" | "sell";
  shares: number;
  usd: number;
  referencePrice: number | null;
  gapPct: number | null;
  at: number;
}

export interface Mark {
  heldShares: number | null;
  pricePerShareUsd: number | null;
  gapPct: number | null;
}

export interface PremiumSplit {
  entryGapPct: number;
  nowGapPct: number;
  stockMoveUsd: number;
  premiumChangeUsd: number;
  executionUsd: number;
}

export type PremiumMissing = "entry_reference" | "now_reference" | "no_open_shares";

export interface PositionPnl {
  trades: number;
  openShares: number;
  untrackedShares: number;
  missingShares: number;
  unmatchedSellShares: number;
  avgCostPerShare: number | null;
  costBasisUsd: number;
  valueUsd: number | null;
  unrealizedUsd: number | null;
  unrealizedPct: number | null;
  realizedUsd: number;
  realizedCostUsd: number;
  realizedPct: number | null;
  premium: PremiumSplit | null;
  premiumMissing: PremiumMissing | null;
}

interface Lot {
  shares: number;
  cost: number;
  referencePrice: number | null;
  gapPct: number | null;
}

const EPSILON = 1e-9;
const SHARE_TOLERANCE = 1e-4;

function scaleLots(lots: Lot[], keep: number): Lot[] {
  if (keep <= EPSILON) return [];
  return lots.map((lot) => ({ ...lot, shares: lot.shares * keep, cost: lot.cost * keep }));
}

const sum = (lots: Lot[], key: "shares" | "cost") => lots.reduce((total, lot) => total + lot[key], 0);

function premiumSplit(lots: Lot[], mark: Mark): { premium: PremiumSplit | null; missing: PremiumMissing | null } {
  const shares = sum(lots, "shares");
  if (shares <= EPSILON) return { premium: null, missing: "no_open_shares" };
  if (lots.some((lot) => lot.referencePrice === null || lot.gapPct === null)) return { premium: null, missing: "entry_reference" };
  if (mark.pricePerShareUsd === null || mark.gapPct === null || mark.gapPct <= -100) return { premium: null, missing: "now_reference" };
  const referenceNow = mark.pricePerShareUsd / (1 + mark.gapPct / 100);
  let stockMoveUsd = 0;
  let premiumChangeUsd = 0;
  let executionUsd = 0;
  let weightedGap = 0;
  for (const lot of lots) {
    const entryGap = lot.gapPct!;
    const entryReference = lot.referencePrice!;
    stockMoveUsd += lot.shares * (referenceNow - entryReference) * (1 + entryGap / 100);
    premiumChangeUsd += (lot.shares * referenceNow * (mark.gapPct - entryGap)) / 100;
    executionUsd += lot.cost - lot.shares * entryReference * (1 + entryGap / 100);
    weightedGap += lot.shares * entryGap;
  }
  return {
    premium: { entryGapPct: weightedGap / shares, nowGapPct: mark.gapPct, stockMoveUsd, premiumChangeUsd, executionUsd },
    missing: null,
  };
}

export function positionPnl(fills: readonly Fill[], mark: Mark): PositionPnl {
  const ordered = [...fills].sort((a, b) => a.at - b.at || (a.side === b.side ? 0 : a.side === "buy" ? -1 : 1));
  let lots: Lot[] = [];
  let realizedUsd = 0;
  let realizedCostUsd = 0;
  let unmatchedSellShares = 0;

  for (const fill of ordered) {
    if (!(fill.shares > 0) || !(fill.usd > 0)) continue;
    if (fill.side === "buy") {
      lots.push({ shares: fill.shares, cost: fill.usd, referencePrice: fill.referencePrice, gapPct: fill.gapPct });
      continue;
    }
    const open = sum(lots, "shares");
    const matched = Math.min(fill.shares, open);
    unmatchedSellShares += fill.shares - matched;
    if (matched <= EPSILON) continue;
    const costOut = (sum(lots, "cost") * matched) / open;
    realizedUsd += (fill.usd * matched) / fill.shares - costOut;
    realizedCostUsd += costOut;
    lots = scaleLots(lots, 1 - matched / open);
  }

  const journalShares = sum(lots, "shares");
  const held = mark.heldShares;
  const tolerance = Math.max(journalShares, held ?? 0) * SHARE_TOLERANCE;
  const missingShares = held !== null && journalShares - held > tolerance ? journalShares - held : 0;
  const untrackedShares = held !== null && held - journalShares > tolerance ? held - journalShares : 0;
  if (held !== null && journalShares > EPSILON) lots = scaleLots(lots, Math.min(1, held / journalShares));

  const openShares = sum(lots, "shares");
  const costBasisUsd = sum(lots, "cost");
  const hasOpen = openShares > EPSILON;
  const valueUsd = hasOpen && mark.pricePerShareUsd !== null ? openShares * mark.pricePerShareUsd : null;
  const unrealizedUsd = valueUsd === null ? null : valueUsd - costBasisUsd;
  const split = premiumSplit(lots, mark);

  return {
    trades: ordered.length,
    openShares: hasOpen ? openShares : 0,
    untrackedShares,
    missingShares,
    unmatchedSellShares,
    avgCostPerShare: hasOpen ? costBasisUsd / openShares : null,
    costBasisUsd: hasOpen ? costBasisUsd : 0,
    valueUsd,
    unrealizedUsd,
    unrealizedPct: unrealizedUsd === null || costBasisUsd <= 0 ? null : (unrealizedUsd / costBasisUsd) * 100,
    realizedUsd,
    realizedCostUsd,
    realizedPct: realizedCostUsd > 0 ? (realizedUsd / realizedCostUsd) * 100 : null,
    premium: split.premium,
    premiumMissing: split.missing,
  };
}

export interface PnlTotals {
  costBasisUsd: number;
  unrealizedUsd: number;
  unrealizedPct: number | null;
  realizedUsd: number;
  realizedCostUsd: number;
  tracked: number;
  unpriced: number;
}

export function totalPnl(positions: readonly PositionPnl[]): PnlTotals {
  let costBasisUsd = 0;
  let unrealizedUsd = 0;
  let realizedUsd = 0;
  let realizedCostUsd = 0;
  let unpriced = 0;
  for (const p of positions) {
    realizedUsd += p.realizedUsd;
    realizedCostUsd += p.realizedCostUsd;
    if (p.openShares <= 0) continue;
    if (p.unrealizedUsd === null) {
      unpriced += 1;
      continue;
    }
    costBasisUsd += p.costBasisUsd;
    unrealizedUsd += p.unrealizedUsd;
  }
  return {
    costBasisUsd,
    unrealizedUsd,
    unrealizedPct: costBasisUsd > 0 ? (unrealizedUsd / costBasisUsd) * 100 : null,
    realizedUsd,
    realizedCostUsd,
    tracked: positions.length,
    unpriced,
  };
}
