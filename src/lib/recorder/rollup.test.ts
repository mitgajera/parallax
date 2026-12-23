import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { getState, insertSnapshots, setState, syncRegistry, type SnapshotRow } from "@/lib/db/repo";
import { connectTestDb, resetTables } from "@/lib/db/test-db";
import type { Asset } from "@/lib/domain/types";
import { type GapBucketRecord, getFirstSnapshotAt, getGapBuckets, getSnapshotBuckets } from "@/lib/queries/asset";
import { DAILY_RETENTION_MS, HOUR_MS, HOURLY_RETENTION_MS, rollupHours, rollupIfDue, rolledUntil } from "./rollup";

const MINT_A = "Xsc9qvGR1efVDFGLrVsmkzv3qi45LTBjeUKSPmx9qEh";
const MINT_B = "XsbEhLAtcf6HdfpFZ5xEMdqW8nfAvcsP5bdudRLJzJp";
const T0 = Date.parse("2026-12-14T13:00:00Z");

const db = await connectTestDb("test_rollup");

const registry: Asset[] = [
  {
    rwaId: "nvidia",
    name: "Nvidia",
    ticker: "NVDA",
    assetClass: "stock",
    referenceSymbol: "NVDA",
    tokens: [
      { coinId: "nvidia-xstock", symbol: "NVDAX", issuerId: "x", issuerName: "xStocks", mint: MINT_A },
      { coinId: "nvidia-ondo", symbol: "NVDAON", issuerId: "o", issuerName: "Ondo", mint: MINT_B },
    ],
  },
];

function snap(observedAt: number, over: Partial<SnapshotRow> = {}): SnapshotRow {
  return {
    observedAt,
    mint: MINT_A,
    rwaId: "nvidia",
    tokenPriceUsd: 150,
    multiplier: 1.01,
    liquidityUsd: 1_000,
    stockRefPrice: null,
    referenceSymbol: "NVDA",
    referencePrice: 152,
    referenceObservedAt: observedAt,
    referenceSource: "finnhub",
    session: "open",
    closedReason: null,
    gapPct: 0.5,
    verdict: "premium",
    driftReason: null,
    ...over,
  };
}

// Several hours of mixed rows: two tokens, both sessions, missing and implausible gaps, a multiplier change.
function fixture(): SnapshotRow[] {
  const rows: SnapshotRow[] = [];
  for (let h = 0; h < 6; h++) {
    for (let m = 0; m < 60; m += 10) {
      const t = T0 + h * HOUR_MS + m * 60_000 + 7_000;
      const open = h < 3;
      rows.push(
        snap(t, {
          gapPct: Math.sin(h * 7 + m) * 2,
          session: open ? "open" : "closed",
          closedReason: open ? null : "after_hours",
          multiplier: h >= 4 ? 1.02 : 1.01,
          referencePrice: 150 + h + m / 100,
        }),
      );
      rows.push(snap(t + 2_000, { mint: MINT_B, multiplier: null, gapPct: m === 20 ? null : Math.cos(h + m) * 3, session: m < 30 ? "open" : "closed" }));
    }
    rows.push(snap(T0 + h * HOUR_MS + 55 * 60_000, { gapPct: 40, driftReason: "implausible_gap", verdict: "drift" }));
  }
  return rows;
}

const close = (rows: GapBucketRecord[]) => rows.map((row) => ({ ...row, g: Math.round(row.g * 1e9) / 1e9 }));

describe.runIf(db)("hourly rollup (requires local Postgres: pnpm db:up)", () => {
  const conn = db!;
  const end = T0 + 6 * HOUR_MS;

  beforeEach(async () => {
    await resetTables(conn);
    await syncRegistry(conn, registry);
    await insertSnapshots(conn, fixture());
  });
  afterAll(() => conn.end({ timeout: 5 }));

  it("serves the same gap buckets and candle points after raw rows are summarised and deleted", async () => {
    const gapsBefore = close(await getGapBuckets(conn, "nvidia", T0, end, HOUR_MS));
    const twoHoursBefore = close(await getGapBuckets(conn, "nvidia", T0, end, 2 * HOUR_MS));
    const candlesBefore = await getSnapshotBuckets(conn, MINT_A, 4 * HOUR_MS, T0);
    const firstBefore = await getFirstSnapshotAt(conn, "nvidia");
    expect(gapsBefore.length).toBeGreaterThan(6);

    await rollupHours(conn, T0, T0 + 4 * HOUR_MS);
    expect(await rolledUntil(conn)).toBe(T0 + 4 * HOUR_MS);
    expect(close(await getGapBuckets(conn, "nvidia", T0, end, HOUR_MS))).toEqual(gapsBefore);

    await conn`DELETE FROM snapshots WHERE observed_at < ${new Date(T0 + 4 * HOUR_MS)}`;
    expect(close(await getGapBuckets(conn, "nvidia", T0, end, HOUR_MS))).toEqual(gapsBefore);
    expect(close(await getGapBuckets(conn, "nvidia", T0, end, 2 * HOUR_MS))).toEqual(twoHoursBefore);
    expect(await getSnapshotBuckets(conn, MINT_A, 4 * HOUR_MS, T0)).toEqual(candlesBefore);
    expect(await getFirstSnapshotAt(conn, "nvidia")).toBe(firstBefore);
  });

  it("keeps sub-hour buckets on raw snapshots only", async () => {
    await rollupHours(conn, T0, T0 + 4 * HOUR_MS);
    await conn`DELETE FROM snapshots WHERE observed_at < ${new Date(T0 + 4 * HOUR_MS)}`;
    const rows = await getGapBuckets(conn, "nvidia", T0, end, 30 * 60_000);
    expect(rows.every((row) => row.k >= T0 + 4 * HOUR_MS)).toBe(true);
  });

  it("is safe to rerun over the same hours", async () => {
    const first = await rollupHours(conn, T0, end);
    const again = await rollupHours(conn, T0, end);
    expect(again).toBe(first);
    const [{ n }] = await conn<{ n: number }[]>`SELECT count(*)::int AS n FROM snapshot_hourly`;
    expect(n).toBe(first);
  });

  it("rolls up complete hours once per hour and drops expired summaries", async () => {
    const now = end + 20 * 60_000;
    expect(await rollupIfDue(conn, now)).toEqual({ from: T0, to: end, rows: expect.any(Number) });
    expect(await getState(conn, "rolled_until")).toEqual({ until: end });
    expect(await rollupIfDue(conn, now + 10 * 60_000)).toBeNull();

    await insertSnapshots(conn, [snap(end + 30 * 60_000)]);
    const next = await rollupIfDue(conn, end + HOUR_MS + 60_000);
    expect(next).toEqual({ from: end - 3 * HOUR_MS, to: end + HOUR_MS, rows: expect.any(Number) });
    expect(await rolledUntil(conn)).toBe(end + HOUR_MS);

    const lastBefore = await getSnapshotBuckets(conn, MINT_A, 24 * HOUR_MS, T0 - 24 * HOUR_MS);
    const catchUp = await rollupIfDue(conn, end + HOURLY_RETENTION_MS + 2 * HOUR_MS);
    expect(catchUp).toEqual({ from: end - 2 * HOUR_MS, to: end + 25 * HOUR_MS, rows: expect.any(Number) });
    const perDay = await conn<{ mint: string; n: number }[]>`SELECT mint, count(*)::int AS n FROM snapshot_hourly GROUP BY mint, date_trunc('day', hour, 'UTC')`;
    expect(perDay.map((row) => row.n)).toEqual([1, 1]);
    await conn`DELETE FROM snapshots`;
    expect(await getSnapshotBuckets(conn, MINT_A, 24 * HOUR_MS, T0 - 24 * HOUR_MS)).toEqual(lastBefore);

    await setState(conn, "rolled_until", { until: end + HOURLY_RETENTION_MS });
    await rollupIfDue(conn, end + DAILY_RETENTION_MS + 2 * HOUR_MS);
    const [{ n }] = await conn<{ n: number }[]>`SELECT count(*)::int AS n FROM snapshot_hourly`;
    expect(n).toBe(0);
  });

  it("skips a run while another one holds the rollup lock", async () => {
    const other = await conn.reserve();
    try {
      await other`BEGIN`;
      await other`SELECT pg_advisory_xact_lock(hashtext('snapshot_rollup'))`;
      expect(await rollupHours(conn, T0, end)).toBeNull();
      expect(await rollupIfDue(conn, end + 10 * 60_000)).toBeNull();
      expect(await getState(conn, "rolled_until")).toBeNull();
      await other`ROLLBACK`;
    } finally {
      other.release();
    }
    expect(await rollupHours(conn, T0, end)).toBeGreaterThan(0);
  });

  it("does nothing when there are no snapshots yet", async () => {
    await resetTables(conn);
    expect(await rollupIfDue(conn, end)).toBeNull();
  });
});
