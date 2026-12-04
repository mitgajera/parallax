import type { LadderPoint } from "@/lib/domain/types";
import { DEFAULT_MAX_REFERENCE_AGE_MS, MAX_CLOCK_SKEW_MS } from "@/lib/pricing/gap";
import { maxSizeForEdge, tokenVsRealEdge } from "@/lib/pricing/edge";
import { OPPORTUNITY_MAX_AGE_MS } from "@/lib/queries/opportunities";
import type { LadderRow, Opportunity } from "@/lib/trade/types";

export const CANDIDATE_WINDOW_MS = 10 * 60 * 1000;
export const MIN_CANDIDATE_LIQUIDITY_USD = 25_000;
export const MIN_CANDIDATE_GAP_PCT = 0.25;

export interface LatestSnapshot {
  mint: string;
  rwaId: string;
  observedAt: number;
  verdict: "premium" | "drift" | null;
  gapPct: number | null;
  liquidityUsd: number | null;
  referenceSymbol: string | null;
  referencePrice: number | null;
  referenceObservedAt: number | null;
  storedReferencePrice: number | null;
  storedReferenceObservedAt: number | null;
}

export interface Candidate {
  mint: string;
  rwaId: string;
  snapshotObservedAt: number;
  gapPct: number;
  liquidityUsd: number;
  referenceSymbol: string;
  referencePrice: number;
  referenceObservedAt: number;
  score: number;
}

export function candidateScore(gapPct: number, liquidityUsd: number): number {
  return Math.abs(gapPct) * Math.log10(liquidityUsd);
}

function newestReference(snapshot: LatestSnapshot): { price: number; observedAt: number } | null {
  const fromSnapshot =
    snapshot.referencePrice !== null && snapshot.referencePrice > 0 && snapshot.referenceObservedAt !== null
      ? { price: snapshot.referencePrice, observedAt: snapshot.referenceObservedAt }
      : null;
  const stored =
    snapshot.storedReferencePrice !== null && snapshot.storedReferencePrice > 0 && snapshot.storedReferenceObservedAt !== null
      ? { price: snapshot.storedReferencePrice, observedAt: snapshot.storedReferenceObservedAt }
      : null;
  if (!fromSnapshot) return stored;
  if (!stored) return fromSnapshot;
  return stored.observedAt > fromSnapshot.observedAt ? stored : fromSnapshot;
}

function latestPerMint(snapshots: LatestSnapshot[]): LatestSnapshot[] {
  const latest = new Map<string, LatestSnapshot>();
  for (const snapshot of snapshots) {
    const current = latest.get(snapshot.mint);
    if (!current || snapshot.observedAt > current.observedAt) latest.set(snapshot.mint, snapshot);
  }
  return [...latest.values()];
}

export function selectCandidates(input: {
  snapshots: LatestSnapshot[];
  verifiedMints: Set<string>;
  isMarketOpen: (rwaId: string) => boolean;
  now: number;
}): Candidate[] {
  const { verifiedMints, isMarketOpen, now } = input;
  const candidates: Candidate[] = [];
  for (const snapshot of latestPerMint(input.snapshots)) {
    if (!verifiedMints.has(snapshot.mint)) continue;
    if (snapshot.verdict !== "premium" || snapshot.gapPct === null || !Number.isFinite(snapshot.gapPct)) continue;
    if (now - snapshot.observedAt > CANDIDATE_WINDOW_MS || snapshot.observedAt - now > MAX_CLOCK_SKEW_MS) continue;
    if (snapshot.liquidityUsd === null || !(snapshot.liquidityUsd >= MIN_CANDIDATE_LIQUIDITY_USD)) continue;
    if (Math.abs(snapshot.gapPct) < MIN_CANDIDATE_GAP_PCT) continue;
    if (snapshot.referenceSymbol === null || !isMarketOpen(snapshot.rwaId)) continue;
    const reference = newestReference(snapshot);
    if (!reference) continue;
    const referenceAge = now - reference.observedAt;
    if (referenceAge > DEFAULT_MAX_REFERENCE_AGE_MS || referenceAge < -MAX_CLOCK_SKEW_MS) continue;
    candidates.push({
      mint: snapshot.mint,
      rwaId: snapshot.rwaId,
      snapshotObservedAt: snapshot.observedAt,
      gapPct: snapshot.gapPct,
      liquidityUsd: snapshot.liquidityUsd,
      referenceSymbol: snapshot.referenceSymbol,
      referencePrice: reference.price,
      referenceObservedAt: reference.observedAt,
      score: candidateScore(snapshot.gapPct, snapshot.liquidityUsd),
    });
  }
  return candidates.sort((a, b) => b.score - a.score || a.mint.localeCompare(b.mint));
}

export function orderForRun(ranked: Candidate[], lastComputedAt: Record<string, number>): Candidate[] {
  const rank = new Map(ranked.map((candidate, index) => [candidate.mint, index]));
  return [...ranked].sort((a, b) => {
    const last = (lastComputedAt[a.mint] ?? -Infinity) - (lastComputedAt[b.mint] ?? -Infinity);
    if (last !== 0 && !Number.isNaN(last)) return last;
    return rank.get(a.mint)! - rank.get(b.mint)!;
  });
}

export interface EdgeSummary {
  side: Opportunity["side"];
  grossPct: number;
  tokenMidUsd: number;
  ladder: LadderRow[];
  bestNetPct: number | null;
  maxSizeUsd: number | null;
}

function smallestSizePrice(ladder: LadderPoint[]): number {
  return [...ladder].sort((a, b) => a.sizeUsd - b.sizeUsd)[0].effectivePricePerShareUsd;
}

export function summarizeEdge(input: {
  referencePrice: number;
  buyLadder: LadderPoint[];
  sellLadder: LadderPoint[];
  sizesUsd: readonly number[];
  minNetPct: number;
}): EdgeSummary | null {
  const { referencePrice, buyLadder, sellLadder, sizesUsd, minNetPct } = input;
  if (buyLadder.length === 0 || sellLadder.length === 0) return null;

  const ladder: LadderRow[] = [];
  let side: Opportunity["side"] | null = null;
  for (const sizeUsd of [...sizesUsd].sort((a, b) => a - b)) {
    const edge = tokenVsRealEdge({ referencePrice, buyLadder, sellLadder, sizeUsd });
    if (!edge) continue;
    side ??= edge.side;
    ladder.push({
      sizeUsd,
      grossPct: edge.grossPct,
      entryCostPct: edge.entryCostPct,
      exitCostPct: edge.exitCostPct,
      netPct: edge.netPct,
    });
  }
  if (side === null || ladder.length === 0) return null;

  return {
    side,
    grossPct: ladder[0].grossPct,
    tokenMidUsd: (smallestSizePrice(buyLadder) + smallestSizePrice(sellLadder)) / 2,
    ladder,
    bestNetPct: Math.max(...ladder.map((row) => row.netPct)),
    maxSizeUsd: maxSizeForEdge(ladder, minNetPct),
  };
}

export function staleCutoff(now: number): number {
  return now - OPPORTUNITY_MAX_AGE_MS;
}

export function pruneLastComputed(lastComputedAt: Record<string, number>, candidates: Candidate[]): Record<string, number> {
  const keep = new Set(candidates.map((candidate) => candidate.mint));
  return Object.fromEntries(Object.entries(lastComputedAt).filter(([mint]) => keep.has(mint)));
}
