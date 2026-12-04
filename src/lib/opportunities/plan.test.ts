import { describe, expect, it } from "vitest";
import { OPPORTUNITY_MAX_AGE_MS } from "@/lib/queries/opportunities";
import { LADDER_SIZES_USD, MIN_ACTIONABLE_NET_PCT } from "@/lib/trade/types";
import {
  candidateScore,
  CANDIDATE_WINDOW_MS,
  orderForRun,
  pruneLastComputed,
  selectCandidates,
  staleCutoff,
  summarizeEdge,
  type LatestSnapshot,
} from "./plan";

const NOW = Date.parse("2026-12-03T16:00:00Z");
const A = "Xsc9qvGR1efVDFGLrVsmkzv3qi45LTBjeUKSPmx9qEh";
const B = "gEGtLTPNQ7jcg25zTetkbmF7teoDLcrfTnQfmn2ondo";
const C = "XsDoVfqeBukxuZHWhdvWHBhgEHjGNst4MLodqsJHzoB";

function snap(overrides: Partial<LatestSnapshot> = {}): LatestSnapshot {
  return {
    mint: A,
    rwaId: "nvidia",
    observedAt: NOW - 60_000,
    verdict: "premium",
    gapPct: -1,
    liquidityUsd: 1_000_000,
    referenceSymbol: "NVDA",
    referencePrice: 100,
    referenceObservedAt: NOW - 120_000,
    storedReferencePrice: null,
    storedReferenceObservedAt: null,
    ...overrides,
  };
}

const select = (snapshots: LatestSnapshot[], open = true) =>
  selectCandidates({ snapshots, verifiedMints: new Set([A, B, C]), isMarketOpen: () => open, now: NOW });

describe("selectCandidates", () => {
  it("keeps a fresh, liquid, premium snapshot with a gap of at least 0.25%", () => {
    const [candidate] = select([snap()]);
    expect(candidate).toMatchObject({ mint: A, gapPct: -1, referencePrice: 100, referenceSymbol: "NVDA", snapshotObservedAt: NOW - 60_000 });
  });

  it("drops drift, missing gap, thin liquidity, small gaps and unverified mints", () => {
    expect(select([snap({ verdict: "drift" })])).toEqual([]);
    expect(select([snap({ verdict: null })])).toEqual([]);
    expect(select([snap({ gapPct: null })])).toEqual([]);
    expect(select([snap({ liquidityUsd: 24_999 })])).toEqual([]);
    expect(select([snap({ liquidityUsd: null })])).toEqual([]);
    expect(select([snap({ gapPct: 0.249 })])).toEqual([]);
    expect(select([snap({ gapPct: -0.249 })])).toEqual([]);
    expect(select([snap({ mint: "Lookalike1111111111111111111111111111111111" })])).toEqual([]);
    expect(select([snap({ liquidityUsd: 25_000, gapPct: 0.25 })])).toHaveLength(1);
  });

  it("drops snapshots older than the window and when the market is no longer open", () => {
    expect(select([snap({ observedAt: NOW - CANDIDATE_WINDOW_MS - 1 })])).toEqual([]);
    expect(select([snap({ observedAt: NOW - CANDIDATE_WINDOW_MS })])).toHaveLength(1);
    expect(select([snap()], false)).toEqual([]);
  });

  it("uses only the latest snapshot per mint, so a newer drift row cancels an older premium", () => {
    expect(select([snap(), snap({ observedAt: NOW - 30_000, verdict: "drift" })])).toEqual([]);
  });

  it("prefers the newer of the snapshot reference and the stored reference, and drops stale references", () => {
    const newer = select([snap({ storedReferencePrice: 101, storedReferenceObservedAt: NOW - 10_000 })])[0];
    expect(newer.referencePrice).toBe(101);
    expect(newer.referenceObservedAt).toBe(NOW - 10_000);
    const older = select([snap({ storedReferencePrice: 99, storedReferenceObservedAt: NOW - 500_000 })])[0];
    expect(older.referencePrice).toBe(100);
    expect(select([snap({ referenceObservedAt: NOW - 11 * 60_000 })])).toEqual([]);
    expect(select([snap({ referencePrice: null, referenceObservedAt: null })])).toEqual([]);
  });

  it("ranks by abs(gap) times log10(liquidity) so a big gap on a thin pool can trail a smaller gap on a deep one", () => {
    expect(candidateScore(-2, 100_000)).toBeCloseTo(10, 12);
    const ranked = select([
      snap({ mint: A, gapPct: 0.5, liquidityUsd: 10_000_000 }),
      snap({ mint: B, gapPct: -0.6, liquidityUsd: 30_000 }),
      snap({ mint: C, gapPct: 2, liquidityUsd: 50_000 }),
    ]);
    expect(ranked.map((c) => c.mint)).toEqual([C, A, B]);
    expect(ranked[1].score).toBeCloseTo(0.5 * 7, 12);
  });
});

describe("orderForRun", () => {
  const ranked = select([
    snap({ mint: A, gapPct: 3 }),
    snap({ mint: B, gapPct: 2 }),
    snap({ mint: C, gapPct: 1 }),
  ]);

  it("round-robins: never computed first in rank order, then least recently computed", () => {
    expect(orderForRun(ranked, {}).map((c) => c.mint)).toEqual([A, B, C]);
    expect(orderForRun(ranked, { [A]: NOW - 60_000 }).map((c) => c.mint)).toEqual([B, C, A]);
    expect(orderForRun(ranked, { [A]: NOW - 60_000, [B]: NOW - 120_000, [C]: NOW - 60_000 }).map((c) => c.mint)).toEqual([B, A, C]);
  });

  it("prunes rotation state to current candidates", () => {
    expect(pruneLastComputed({ [A]: 1, gone: 2 }, ranked)).toEqual({ [A]: 1 });
  });
});

describe("summarizeEdge", () => {
  const buyLadder = [
    { sizeUsd: 100, effectivePricePerShareUsd: 99 },
    { sizeUsd: 1_000, effectivePricePerShareUsd: 99.2 },
    { sizeUsd: 5_000, effectivePricePerShareUsd: 99.6 },
    { sizeUsd: 20_000, effectivePricePerShareUsd: 100.5 },
  ];
  const sellLadder = [
    { sizeUsd: 100, effectivePricePerShareUsd: 98.8 },
    { sizeUsd: 1_000, effectivePricePerShareUsd: 98.6 },
    { sizeUsd: 5_000, effectivePricePerShareUsd: 98 },
    { sizeUsd: 20_000, effectivePricePerShareUsd: 97 },
  ];
  const base = { referencePrice: 100, buyLadder, sellLadder, sizesUsd: LADDER_SIZES_USD, minNetPct: MIN_ACTIONABLE_NET_PCT };

  it("builds per-size rows from the mid, best net across sizes and the largest size still above the threshold", () => {
    const summary = summarizeEdge(base)!;
    const mid = (99 + 98.8) / 2;
    expect(summary.side).toBe("buy_token");
    expect(summary.tokenMidUsd).toBeCloseTo(mid, 12);
    expect(summary.grossPct).toBeCloseTo((100 / mid - 1) * 100, 12);
    expect(summary.ladder.map((r) => r.sizeUsd)).toEqual([100, 1_000, 5_000, 20_000]);
    const net = (buy: number, sell: number) => (((100 * sell) / mid / buy - 1) * 100);
    expect(summary.ladder[0].netPct).toBeCloseTo(net(99, 98.8), 10);
    expect(summary.ladder[1].netPct).toBeCloseTo(net(99.2, 98.6), 10);
    expect(summary.ladder[2].netPct).toBeLessThan(0);
    expect(summary.ladder[0].entryCostPct).toBeCloseTo((99 / mid - 1) * 100, 10);
    expect(summary.ladder[0].exitCostPct).toBeCloseTo((1 - 98.8 / mid) * 100, 10);
    expect(summary.bestNetPct).toBeCloseTo(net(99, 98.8), 10);
    expect(summary.maxSizeUsd).toBe(1_000);
  });

  it("detects the sell side when the token trades above the reference", () => {
    const summary = summarizeEdge({ ...base, referencePrice: 97 })!;
    expect(summary.side).toBe("sell_token");
    expect(summary.grossPct).toBeCloseTo(((99 + 98.8) / 2 / 97 - 1) * 100, 10);
  });

  it("keeps only sizes both ladders cover", () => {
    const summary = summarizeEdge({ ...base, sellLadder: sellLadder.slice(0, 2) })!;
    expect(summary.ladder.map((r) => r.sizeUsd)).toEqual([100, 1_000]);
  });

  it("reports a null max size when even the smallest size is below the threshold, with best net still shown", () => {
    const summary = summarizeEdge({ ...base, referencePrice: 99.1 })!;
    expect(summary.maxSizeUsd).toBeNull();
    expect(summary.bestNetPct).not.toBeNull();
    expect(summary.bestNetPct!).toBeLessThan(MIN_ACTIONABLE_NET_PCT);
  });

  it("returns null for an empty ladder, a crossed book or a mid equal to the reference", () => {
    expect(summarizeEdge({ ...base, buyLadder: [] })).toBeNull();
    expect(summarizeEdge({ ...base, sellLadder: [] })).toBeNull();
    expect(summarizeEdge({ ...base, sellLadder: [{ sizeUsd: 100, effectivePricePerShareUsd: 99.5 }] })).toBeNull();
    expect(summarizeEdge({ ...base, referencePrice: (99 + 98.8) / 2 })).toBeNull();
  });
});

describe("staleCutoff", () => {
  it("matches the read query's 15 minute window", () => {
    expect(OPPORTUNITY_MAX_AGE_MS).toBe(15 * 60_000);
    expect(staleCutoff(NOW)).toBe(NOW - 15 * 60_000);
  });
});
