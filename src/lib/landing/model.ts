import { type AssetGroup, groupByAsset, LIQUID_GROUP_USD } from "@/components/board/board-model";
import type { AssetClass } from "@/lib/domain/types";
import type { BoardRow } from "@/lib/queries/board";

export interface LandingRow {
  rwaId: string;
  ticker: string;
  name: string;
  assetClass: AssetClass;
  image: string | null;
  mint: string;
  realPrice: number;
  tokenPrice: number;
  gapPct: number;
  tradable: boolean;
  liquidityUsd: number;
  issuers: number;
}

export interface SparkPoint {
  t: number;
  price: number;
}

export const WINDOW_ROWS = 14;
export const HERO_PICKS = 5;

function toLandingRow(group: AssetGroup): LandingRow | null {
  const row = group.best;
  if (row.gapPct === null || row.referencePrice === null || row.driftReason === "implausible_gap") return null;
  return {
    rwaId: group.rwaId,
    ticker: group.ticker,
    name: group.assetName,
    assetClass: group.assetClass,
    image: group.image,
    mint: row.mint,
    realPrice: row.referencePrice,
    tokenPrice: row.referencePrice * (1 + row.gapPct / 100),
    gapPct: row.gapPct,
    tradable: row.verdict === "premium",
    liquidityUsd: group.liquidityUsd,
    issuers: new Set(group.tokens.map((token) => token.issuerName)).size,
  };
}

export function liquidRows(rows: readonly BoardRow[]): LandingRow[] {
  return groupByAsset(rows)
    .filter((group) => group.liquidityUsd >= LIQUID_GROUP_USD)
    .map(toLandingRow)
    .filter((row): row is LandingRow => row !== null)
    .sort((a, b) => b.liquidityUsd - a.liquidityUsd);
}

export function widestGaps(rows: readonly LandingRow[], limit: number): LandingRow[] {
  // Tradable gaps lead, so a stale token never tops the list while the market is open.
  return [...rows]
    .sort((a, b) => Number(b.tradable) - Number(a.tradable) || Math.abs(b.gapPct) - Math.abs(a.gapPct) || b.liquidityUsd - a.liquidityUsd)
    .slice(0, limit);
}

export function sparkChangePct(points: readonly SparkPoint[]): number | null {
  if (points.length < 2) return null;
  const first = points[0].price;
  const last = points[points.length - 1].price;
  return first > 0 ? ((last - first) / first) * 100 : null;
}
