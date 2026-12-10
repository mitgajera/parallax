import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { insertSnapshots, syncRegistry, type SnapshotRow } from "@/lib/db/repo";
import { connectTestDb, resetTables } from "@/lib/db/test-db";
import type { Asset } from "@/lib/domain/types";
import { MIN_TRACKING_SAMPLES } from "@/lib/issuers/model";
import { upsertOpportunity } from "@/lib/opportunities/repo";
import { getIssuerTracking } from "./issuers";

const db = await connectTestDb("test_issuers");

const NOW = Date.parse("2026-12-10T18:00:00Z");
const NVDAX = "Xsc9qvGR1efVDFGLrVsmkzv3qi45LTBjeUKSPmx9qEh";
const NVDAON = "gEGtLTPNQ7jcg25zTetkbmF7teoDLcrfTnQfmn2ondo";
const min = 60_000;

const registry: Asset[] = [
  {
    rwaId: "nvidia",
    name: "Nvidia",
    ticker: "NVDA",
    assetClass: "stock",
    referenceSymbol: "NVDA",
    tokens: [
      { coinId: "nvidia-xstock", symbol: "NVDAx", issuerId: "x", issuerName: "xStocks", mint: NVDAX },
      { coinId: "nvidia-ondo", symbol: "NVDAon", issuerId: "o", issuerName: "Ondo Finance", mint: NVDAON },
    ],
  },
];

function snap(mint: string, at: number, gapPct: number | null, overrides: Partial<SnapshotRow> = {}): SnapshotRow {
  return {
    observedAt: at,
    mint,
    rwaId: "nvidia",
    tokenPriceUsd: 140,
    multiplier: null,
    liquidityUsd: 500_000,
    stockRefPrice: null,
    referenceSymbol: "NVDA",
    referencePrice: 140,
    referenceObservedAt: at,
    referenceSource: "finnhub",
    referenceOpen: null,
    referencePreviousClose: null,
    session: "open",
    closedReason: null,
    gapPct,
    verdict: "premium",
    driftReason: null,
    ...overrides,
  };
}

describe.runIf(db)("getIssuerTracking (requires local Postgres: pnpm db:up)", () => {
  const conn = db!;

  beforeEach(async () => {
    await resetTables(conn);
    await syncRegistry(conn, registry);
  });
  afterAll(() => conn.end({ timeout: 5 }));

  it("scores open-session gaps inside the window and ignores drift, old and future rows", async () => {
    const gaps = Array.from({ length: 40 }, (_, i) => (i % 2 ? 1 : -1) * (i < 20 ? 0.1 : 0.3));
    await insertSnapshots(conn, [
      ...gaps.map((gap, i) => snap(NVDAX, NOW - (i + 1) * min, gap)),
      snap(NVDAX, NOW - 2 * min, 9, { verdict: "drift", session: "closed", driftReason: "market_closed" }),
      snap(NVDAX, NOW - 8 * 24 * 60 * min, 9),
      snap(NVDAX, NOW + min, 9),
      snap(NVDAX, NOW - 3 * min, null, { verdict: null }),
      ...Array.from({ length: 5 }, (_, i) => snap(NVDAON, NOW - (i + 1) * min, 2, { liquidityUsd: 900 })),
    ]);
    await upsertOpportunity(conn, {
      mint: NVDAX,
      rwaId: "nvidia",
      computedAt: NOW - 10 * min,
      snapshotObservedAt: NOW - 10 * min,
      session: "open",
      side: "buy_token",
      referenceSymbol: "NVDA",
      referencePrice: 140,
      referenceObservedAt: NOW - 10 * min,
      tokenMidUsd: 139,
      grossPct: -0.7,
      ladder: [{ sizeUsd: 1_000, grossPct: -0.7, entryCostPct: 0.2, exitCostPct: 0.15, netPct: 0.35 }],
      bestNetPct: 0.35,
      maxSizeUsd: 1_000,
      routers: ["x"],
    });

    const data = await getIssuerTracking(conn, NOW);
    expect(data.samples).toBe(45);
    const [x, o] = data.issuers;
    expect(x).toMatchObject({ issuerName: "xStocks", rankedCount: 1, tokenCount: 1, samples: 40, costCoverage: 1 });
    expect(x.medianAbsGapPct).toBeCloseTo(0.2, 10);
    expect(x.p90AbsGapPct).toBeCloseTo(0.3, 10);
    expect(x.biasPct).toBeCloseTo(0, 10);
    expect(x.roundTripCostPct).toBeCloseTo(0.35, 10);
    expect(x.tokens[0]).toMatchObject({ symbol: "NVDAx", ticker: "NVDA", assetName: "Nvidia", eligibility: "ranked" });
    expect(o).toMatchObject({ issuerName: "Ondo Finance", score: null, rankedCount: 0, samples: 5 });
    expect(o.tokens[0].eligibility).toBe(5 < MIN_TRACKING_SAMPLES ? "few_samples" : "thin");
  });

  it("drops round-trip cost from a stale opportunity", async () => {
    await insertSnapshots(conn, Array.from({ length: 40 }, (_, i) => snap(NVDAX, NOW - (i + 1) * min, 0.1)));
    await upsertOpportunity(conn, {
      mint: NVDAX,
      rwaId: "nvidia",
      computedAt: NOW - 2 * 24 * 60 * min,
      snapshotObservedAt: NOW - 2 * 24 * 60 * min,
      session: "open",
      side: "buy_token",
      referenceSymbol: "NVDA",
      referencePrice: 140,
      referenceObservedAt: NOW - 2 * 24 * 60 * min,
      tokenMidUsd: 139,
      grossPct: -0.7,
      ladder: [{ sizeUsd: 1_000, grossPct: -0.7, entryCostPct: 0.2, exitCostPct: 0.15, netPct: 0.35 }],
      bestNetPct: 0.35,
      maxSizeUsd: 1_000,
      routers: [],
    });
    const [x] = (await getIssuerTracking(conn, NOW)).issuers;
    expect(x.roundTripCostPct).toBeNull();
    expect(x.costCoverage).toBe(0);
  });

  it("still lists every issuer when there is no open-market data", async () => {
    const data = await getIssuerTracking(conn, NOW);
    expect(data.samples).toBe(0);
    expect(data.issuers.map((i) => [i.issuerName, i.score, i.tokenCount, i.samples])).toEqual([
      ["Ondo Finance", null, 1, 0],
      ["xStocks", null, 1, 0],
    ]);
  });
});
