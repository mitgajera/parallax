import { isUp } from "@/components/app/fmt";
import { LIQUID_GROUP_USD } from "@/components/board/board-model";
import type { Company } from "@/components/board/markets-model";
import type { Opportunity } from "@/lib/trade/types";

export type Side = "all" | Opportunity["side"];

export interface DriftEntry {
  rwaId: string;
  name: string;
  ticker: string;
  image: string | null;
  mint: string;
  sparkMint: string;
  real: number | null;
  tok: number | null;
  gap: number;
  tradable: boolean;
  issuers: string[];
  liquidityUsd: number;
}

export const DRIFT_LIMIT = 12;

export function gapSide(gap: number): Opportunity["side"] {
  return isUp(gap) ? "sell_token" : "buy_token";
}

export function widestDrift(companies: readonly Company[], limit = DRIFT_LIMIT): DriftEntry[] {
  return companies
    .filter((c): c is Company & { gap: number } => c.liquidityUsd >= LIQUID_GROUP_USD && c.gap !== null && Number.isFinite(c.gap))
    .sort((a, b) => Math.abs(b.gap) - Math.abs(a.gap) || b.liquidityUsd - a.liquidityUsd)
    .slice(0, limit)
    .map((c) => ({
      rwaId: c.rwaId,
      name: c.name,
      ticker: c.ticker,
      image: c.image,
      mint: c.group.best.mint,
      sparkMint: c.group.best.gapPct !== null ? c.group.best.mint : c.group.lead.mint,
      real: c.real,
      tok: c.tok,
      gap: c.gap,
      tradable: c.tradable,
      issuers: c.issuers,
      liquidityUsd: c.liquidityUsd,
    }));
}

export function bySide<T>(items: readonly T[], side: Side, sideOf: (item: T) => Opportunity["side"]): T[] {
  return side === "all" ? [...items] : items.filter((item) => sideOf(item) === side);
}

export function sideCounts<T>(items: readonly T[], sideOf: (item: T) => Opportunity["side"]): Record<Side, number> {
  const counts: Record<Side, number> = { all: items.length, buy_token: 0, sell_token: 0 };
  for (const item of items) counts[sideOf(item)] += 1;
  return counts;
}

export function alertHref(entry: Pick<DriftEntry, "mint" | "gap">): string {
  const params = new URLSearchParams({ mint: entry.mint, side: gapSide(entry.gap) === "sell_token" ? "premium" : "discount" });
  return `/alerts?${params.toString()}`;
}

export function sparkMints(entries: readonly DriftEntry[], limit = DRIFT_LIMIT): string[] {
  const sides: Side[] = ["all", "buy_token", "sell_token"];
  return [...new Set(sides.flatMap((side) => bySide(entries, side, (e) => gapSide(e.gap)).slice(0, limit).map((e) => e.sparkMint)))];
}
