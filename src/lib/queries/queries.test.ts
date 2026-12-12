import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { insertSnapshots, syncRegistry, type SnapshotRow } from "@/lib/db/repo";
import { connectTestDb, resetTables } from "@/lib/db/test-db";
import type { Asset } from "@/lib/domain/types";
import { getAsset, getGapHistory } from "./asset";
import { getBoardRows, getLastRecordedAt, getLatestBoardRows } from "./board";

const db = await connectTestDb("test_queries");

const NOW = Date.parse("2026-12-04T15:00:00Z");
const NVDAX = "Xsc9qvGR1efVDFGLrVsmkzv3qi45LTBjeUKSPmx9qEh";
const NVDAON = "gEGtLTPNQ7jcg25zTetkbmF7teoDLcrfTnQfmn2ondo";
const TSLAX = "XsDoVfqeBukxuZHWhdvWHBhgEHjGNst4MLodqsJHzoB";

const registry: Asset[] = [
  {
    rwaId: "nvidia",
    name: "Nvidia",
    ticker: "NVDA",
    assetClass: "stock",
    referenceSymbol: "NVDA",
    tokens: [
      { coinId: "nvidia-xstock", symbol: "NVDAX", issuerId: "x", issuerName: "xStocks", mint: NVDAX },
      { coinId: "nvidia-ondo", symbol: "NVDAON", issuerId: "o", issuerName: "Ondo Finance", mint: NVDAON },
    ],
  },
  {
    rwaId: "tesla",
    name: "Tesla",
    ticker: "TSLA",
    assetClass: "stock",
    referenceSymbol: "TSLA",
    tokens: [{ coinId: "tesla-xstock", symbol: "TSLAX", issuerId: "x", issuerName: "xStocks", mint: TSLAX }],
  },
];

function snap(mint: string, rwaId: string, minutesAgo: number, overrides: Partial<SnapshotRow> = {}): SnapshotRow {
  return {
    observedAt: NOW - minutesAgo * 60_000,
    mint,
    rwaId,
    tokenPriceUsd: 150,
    multiplier: null,
    liquidityUsd: 1_000,
    stockRefPrice: null,
    referenceSymbol: "NVDA",
    referencePrice: 152,
    referenceObservedAt: NOW - minutesAgo * 60_000,
    referenceSource: "finnhub",
    session: "open",
    closedReason: null,
    gapPct: -1.3,
    verdict: "premium",
    driftReason: null,
    ...overrides,
  };
}

describe.runIf(db)("queries (requires local Postgres: pnpm db:up)", () => {
  const conn = db!;

  beforeEach(async () => {
    await resetTables(conn);
    await syncRegistry(conn, registry);
  });
  afterAll(() => conn.end({ timeout: 5 }));

  it("returns the latest snapshot per token within the lookback, most liquid first", async () => {
    await insertSnapshots(conn, [
      snap(NVDAX, "nvidia", 30, { tokenPriceUsd: 149, liquidityUsd: 2_900_000 }),
      snap(NVDAX, "nvidia", 5, { tokenPriceUsd: 153.43, liquidityUsd: 2_900_000, gapPct: -2.07 }),
      snap(NVDAON, "nvidia", 10, { liquidityUsd: 4_000 }),
      snap(TSLAX, "tesla", 60 * 7, { liquidityUsd: 9_999_999 }),
    ]);
    const rows = await getBoardRows(conn, NOW);
    expect(rows.map((r) => r.mint)).toEqual([NVDAX, NVDAON]);
    expect(rows[0]).toMatchObject({ tokenPriceUsd: 153.43, gapPct: -2.07, ticker: "NVDA", issuerName: "xStocks", assetClass: "stock", verdict: "premium" });
    expect(rows[0].observedAt).toBe(NOW - 5 * 60_000);
    expect(await getLastRecordedAt(conn)).toBe(NOW - 5 * 60_000);
  });

  it("falls back to the asset's listing symbol when a snapshot has no reference quote", async () => {
    await insertSnapshots(conn, [
      snap(TSLAX, "tesla", 5, { referenceSymbol: null, referencePrice: null, referenceObservedAt: null, referenceSource: null, gapPct: null, verdict: null }),
    ]);
    const [row] = await getBoardRows(conn, NOW);
    expect(row).toMatchObject({ mint: TSLAX, referenceSymbol: "TSLA", referencePrice: null, gapPct: null });
  });

  it("keeps showing the last recorded board when the recorder has paused", async () => {
    await insertSnapshots(conn, [snap(NVDAX, "nvidia", 60 * 16, { tokenPriceUsd: 150 }), snap(TSLAX, "tesla", 60 * 30, {})]);
    expect(await getBoardRows(conn, NOW)).toEqual([]);
    const rows = await getLatestBoardRows(conn, NOW);
    expect(rows.map((r) => r.mint)).toEqual([NVDAX]);
    expect(rows[0]).toMatchObject({ tokenPriceUsd: 150, observedAt: NOW - 16 * 60 * 60_000 });
  });

  it("returns an empty board and null last-recorded time without data", async () => {
    expect(await getLatestBoardRows(conn, NOW)).toEqual([]);
    expect(await getBoardRows(conn, NOW)).toEqual([]);
    expect(await getLastRecordedAt(conn)).toBeNull();
  });

  it("returns an asset with every token, including ones without snapshots yet", async () => {
    await insertSnapshots(conn, [snap(NVDAX, "nvidia", 5, { liquidityUsd: 2_900_000, multiplier: 1.0028 })]);
    const result = await getAsset(conn, "nvidia");
    expect(result?.asset).toEqual({ rwaId: "nvidia", name: "Nvidia", ticker: "NVDA", assetClass: "stock", referenceSymbol: "NVDA" });
    expect(result?.tokens.map((t) => t.mint)).toEqual([NVDAX, NVDAON]);
    expect(result?.tokens[0].latest).toMatchObject({ tokenPriceUsd: 150, multiplier: 1.0028, session: "open" });
    expect(result?.tokens[1].latest).toBeNull();
    expect(await getAsset(conn, "does-not-exist")).toBeNull();
  });

  it("returns gap history in time order, skipping rows without a gap", async () => {
    await insertSnapshots(conn, [
      snap(NVDAX, "nvidia", 20, { gapPct: -1 }),
      snap(NVDAX, "nvidia", 10, { gapPct: null, verdict: null }),
      snap(NVDAON, "nvidia", 5, { gapPct: 0.5, session: "closed" }),
    ]);
    const history = await getGapHistory(conn, "nvidia", NOW);
    expect(history).toEqual([
      { t: NOW - 20 * 60_000, mint: NVDAX, gapPct: -1, session: "open" },
      { t: NOW - 5 * 60_000, mint: NVDAON, gapPct: 0.5, session: "closed" },
    ]);
  });
});
