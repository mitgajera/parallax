import type { LadderRow, Opportunity } from "@/lib/trade/types";

export type WaterfallKind = "gross" | "cost" | "net";

export interface WaterfallSegment {
  key: "gross" | "entry" | "exit" | "net";
  label: string;
  kind: WaterfallKind;
  valuePct: number;
  fromPct: number;
  toPct: number;
}

export interface WaterfallScale {
  minPct: number;
  maxPct: number;
}

export function sideCopy(side: Opportunity["side"]): { title: string; ticketSide: "buy" | "sell" } {
  return side === "buy_token"
    ? { title: "Buy token below real price", ticketSide: "buy" }
    : { title: "Sell token above real price", ticketSide: "sell" };
}

export function sortedLadder(ladder: readonly LadderRow[]): LadderRow[] {
  return ladder.filter((row) => Number.isFinite(row.sizeUsd) && row.sizeUsd > 0).sort((a, b) => a.sizeUsd - b.sizeUsd);
}

export function defaultSizeUsd(opportunity: Pick<Opportunity, "ladder" | "maxSizeUsd">): number | null {
  const ladder = sortedLadder(opportunity.ladder);
  if (ladder.length === 0) return null;
  const { maxSizeUsd } = opportunity;
  if (maxSizeUsd === null) return ladder[0].sizeUsd;
  const within = ladder.filter((row) => row.sizeUsd <= maxSizeUsd);
  return (within.at(-1) ?? ladder[0]).sizeUsd;
}

export function ladderRowAt(ladder: readonly LadderRow[], sizeUsd: number): LadderRow | null {
  return ladder.find((row) => row.sizeUsd === sizeUsd) ?? null;
}

export function waterfallSegments(row: LadderRow): WaterfallSegment[] {
  const afterEntry = row.grossPct - row.entryCostPct;
  const afterExit = afterEntry - row.exitCostPct;
  return [
    { key: "gross", label: "Gross gap", kind: "gross", valuePct: row.grossPct, fromPct: 0, toPct: row.grossPct },
    { key: "entry", label: "Entry cost", kind: "cost", valuePct: -row.entryCostPct, fromPct: row.grossPct, toPct: afterEntry },
    { key: "exit", label: "Exit cost", kind: "cost", valuePct: -row.exitCostPct, fromPct: afterEntry, toPct: afterExit },
    { key: "net", label: "Net edge", kind: "net", valuePct: row.netPct, fromPct: 0, toPct: row.netPct },
  ];
}

export function waterfallScale(segments: readonly WaterfallSegment[]): WaterfallScale {
  const values = segments.flatMap((segment) => [segment.fromPct, segment.toPct]).filter(Number.isFinite);
  const minPct = Math.min(0, ...values);
  const maxPct = Math.max(0, ...values);
  if (maxPct - minPct === 0) return { minPct: 0, maxPct: 1 };
  return { minPct, maxPct };
}

export function segmentBox(segment: WaterfallSegment, scale: WaterfallScale): { leftPct: number; widthPct: number } {
  const span = scale.maxPct - scale.minPct;
  const low = Math.min(segment.fromPct, segment.toPct);
  const high = Math.max(segment.fromPct, segment.toPct);
  return {
    leftPct: ((low - scale.minPct) / span) * 100,
    widthPct: ((high - low) / span) * 100,
  };
}

export function isActionable(row: LadderRow | null, minNetPct: number): boolean {
  return row !== null && Number.isFinite(row.netPct) && row.netPct >= minNetPct;
}

export function tradeHref(opportunity: Pick<Opportunity, "mint" | "side">, sizeUsd: number | null): string {
  const params = new URLSearchParams({ side: sideCopy(opportunity.side).ticketSide });
  if (sizeUsd !== null) params.set("size", String(sizeUsd));
  return `/trade/${encodeURIComponent(opportunity.mint)}?${params.toString()}`;
}
