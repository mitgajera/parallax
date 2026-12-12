import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { insertSnapshots, syncRegistry, type SnapshotRow } from "@/lib/db/repo";
import { connectTestDb, resetTables } from "@/lib/db/test-db";
import type { Asset } from "@/lib/domain/types";
import { getTokenSeries, packTokenSeries, TOKEN_BUCKET_MS } from "./token-series";

const NOW = Date.parse("2026-12-04T15:00:00Z");
const MINT = "Xsc9qvGR1efVDFGLrVsmkzv3qi45LTBjeUKSPmx9qEh";
const bucketAt = (minutesAgo: number) => Math.floor((NOW - minutesAgo * 60_000) / TOKEN_BUCKET_MS);

describe("packTokenSeries", () => {
  it("keeps missing buckets as gaps and reports the 24h change", () => {
    const packed = packTokenSeries(
      [
        { bucket: bucketAt(24 * 60), price: 100 },
        { bucket: bucketAt(60), price: 110 },
      ],
      NOW,
    )!;
    expect(packed.p[0]).toBe(100);
    expect(packed.p.at(-1)).toBe(110);
    expect(packed.p.slice(1, -1).every((v) => v === null)).toBe(true);
    expect(packed.change).toBeCloseTo(10, 6);
  });

  it("reports no change when history does not reach back a day", () => {
    const packed = packTokenSeries(
      [
        { bucket: bucketAt(300), price: 100 },
        { bucket: bucketAt(30), price: 105 },
      ],
      NOW,
    )!;
    expect(packed.change).toBeNull();
  });

  it("returns null for no data", () => {
    expect(packTokenSeries([], NOW)).toBeNull();
  });
});

const db = await connectTestDb("test_token_series");

const registry: Asset[] = [
  {
    rwaId: "nvidia",
    name: "Nvidia",
    ticker: "NVDA",
    assetClass: "stock",
    referenceSymbol: "NVDA",
    tokens: [{ coinId: "nvidia-xstock", symbol: "NVDAX", issuerId: "x", issuerName: "xStocks", mint: MINT }],
  },
];

function snap(minutesAgo: number, overrides: Partial<SnapshotRow> = {}): SnapshotRow {
  return {
    observedAt: NOW - minutesAgo * 60_000,
    mint: MINT,
    rwaId: "nvidia",
    tokenPriceUsd: 150,
    multiplier: null,
    liquidityUsd: 1_000,
    stockRefPrice: null,
    referenceSymbol: "NVDA",
    referencePrice: 100,
    referenceObservedAt: NOW - minutesAgo * 60_000,
    referenceSource: "finnhub",
    session: "closed",
    closedReason: "weekend",
    gapPct: 0,
    verdict: "drift",
    driftReason: "market_closed",
    ...overrides,
  };
}

describe.runIf(db)("getTokenSeries (requires local Postgres: pnpm db:up)", () => {
  const conn = db!;
  beforeEach(async () => {
    await resetTables(conn);
    await syncRegistry(conn, registry);
  });
  afterAll(async () => {
    await conn.end();
  });

  it("prices per share from the reference and gap, skipping bad and old samples", async () => {
    await insertSnapshots(conn, [
      snap(26 * 60, { gapPct: 50 }),
      snap(24 * 60, { gapPct: 1 }),
      snap(120, { gapPct: 900, driftReason: "implausible_gap" }),
      snap(90, { gapPct: 5, driftReason: "stale_token" }),
      snap(10, { gapPct: 2 }),
    ]);
    const series = (await getTokenSeries(conn, [MINT], NOW))[MINT];
    const values = series.p.filter((v): v is number => v !== null);
    expect(values).toEqual([101, 102]);
    expect(series.change).toBeCloseTo((102 / 101 - 1) * 100, 6);
  });
});
