import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { packHourly, type PackedSeries } from "@/components/board/gap-chart-geometry";
import { insertSnapshots, syncRegistry, type SnapshotRow } from "@/lib/db/repo";
import { connectTestDb, resetTables } from "@/lib/db/test-db";
import type { Sql } from "@/lib/db/client";
import type { Asset } from "@/lib/domain/types";
import { HOUR_MS, rollupHours } from "@/lib/recorder/rollup";
import { getHourlyGapSeries, pickSeries, seriesStart } from "./gap-series";
import { downsample, getTokenTrace, TRACE_MAX_POINTS } from "./trace";

const MINT_A = "Xsc9qvGR1efVDFGLrVsmkzv3qi45LTBjeUKSPmx9qEh";
const MINT_B = "XsbEhLAtcf6HdfpFZ5xEMdqW8nfAvcsP5bdudRLJzJp";
const T0 = Date.parse("2026-12-14T13:00:00Z");
const NOW = T0 + 6 * HOUR_MS + 10 * 60_000;

const db = await connectTestDb("test_gap_series");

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
    multiplier: null,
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

// Six hours of two tokens: mixed sessions (including an even split), missing and implausible gaps, one empty hour.
function fixture(): SnapshotRow[] {
  const rows: SnapshotRow[] = [];
  for (let h = 0; h < 6; h++) {
    if (h === 4) continue;
    for (let m = 0; m < 60; m += 10) {
      const t = T0 + h * HOUR_MS + m * 60_000 + 7_000;
      const open = h < 2 || (h === 2 && m < 30);
      rows.push(snap(t, { gapPct: Math.sin(h * 7 + m) * 2, session: open ? "open" : "closed", closedReason: open ? null : "after_hours" }));
      rows.push(snap(t + 2_000, { mint: MINT_B, gapPct: m === 20 ? null : Math.cos(h + m) * 3, session: m < 40 ? "open" : "closed" }));
    }
    rows.push(snap(T0 + h * HOUR_MS + 55 * 60_000, { gapPct: 40, driftReason: "implausible_gap", verdict: "drift" }));
  }
  return rows;
}

// The query this replaced: raw rows only, one row per token per hour.
async function rawSeries(conn: Sql, now: number): Promise<Record<string, PackedSeries>> {
  const rows = await conn<{ mint: string; hour: number; gap: number; open: boolean }[]>`
    SELECT mint, floor(extract(epoch FROM observed_at) / 3600)::int AS hour, avg(gap_pct)::float8 AS gap, avg(CASE WHEN session = 'open' THEN 1 ELSE 0 END) > 0.5 AS open
    FROM snapshots
    WHERE observed_at >= ${new Date(seriesStart(now))} AND gap_pct IS NOT NULL AND drift_reason IS DISTINCT FROM 'implausible_gap'
    GROUP BY 1, 2 ORDER BY 1, 2`;
  const byMint = new Map<string, { hour: number; gap: number; open: boolean }[]>();
  for (const row of rows) byMint.set(row.mint, [...(byMint.get(row.mint) ?? []), row]);
  const out: Record<string, PackedSeries> = {};
  for (const [mint, hours] of byMint) out[mint] = packHourly(hours)!;
  return out;
}

afterAll(() => db?.end({ timeout: 5 }));

describe("pickSeries", () => {
  it("keeps only the requested tokens that have a series", () => {
    expect(pickSeries({ a: 1, b: 2 }, ["b", "c"])).toEqual({ b: 2 });
  });
});

describe.runIf(db)("getHourlyGapSeries (requires local Postgres: pnpm db:up)", () => {
  const conn = db!;

  beforeEach(async () => {
    await resetTables(conn);
    await syncRegistry(conn, registry);
    await insertSnapshots(conn, fixture());
  });

  it("matches the raw-row series before anything is summarised", async () => {
    const expected = await rawSeries(conn, NOW);
    expect(Object.keys(expected).sort()).toEqual([MINT_A, MINT_B].sort());
    expect(await getHourlyGapSeries(conn, NOW)).toEqual(expected);
  });

  it("matches the raw-row series once older hours are summarised and their raw rows deleted", async () => {
    const expected = await rawSeries(conn, NOW);
    await rollupHours(conn, T0, T0 + 4 * HOUR_MS);
    await conn`DELETE FROM snapshots WHERE observed_at < ${new Date(T0 + 4 * HOUR_MS)}`;
    expect(await getHourlyGapSeries(conn, NOW)).toEqual(expected);
  });

  it("filters to the requested tokens and starts at the window", async () => {
    const all = await getHourlyGapSeries(conn, NOW);
    expect(await getHourlyGapSeries(conn, NOW, [MINT_B])).toEqual({ [MINT_B]: all[MINT_B] });
    expect(await getHourlyGapSeries(conn, NOW, [])).toEqual({});
    expect(await getHourlyGapSeries(conn, NOW + 80 * HOUR_MS)).toEqual({});
  });
});

describe.runIf(db)("getTokenTrace thinning (requires local Postgres: pnpm db:up)", () => {
  const conn = db!;
  const token = { mint: MINT_A, rwaId: "nvidia", ticker: "NVDA", symbol: "NVDAX", issuerName: "xStocks" };

  beforeEach(async () => {
    await resetTables(conn);
    await syncRegistry(conn, registry);
  });

  it.each([TRACE_MAX_POINTS - 3, TRACE_MAX_POINTS, TRACE_MAX_POINTS + 1, 1_441, 2_000])("picks the rows downsample would from %i points", async (count) => {
    const start = NOW - 23 * HOUR_MS;
    const step = Math.floor((23 * HOUR_MS) / count);
    const rows = Array.from({ length: count }, (_, i) => snap(start + i * step, { gapPct: (i % 17) / 10, referencePrice: 100 + i / 1000 }));
    await insertSnapshots(conn, rows);
    const trace = await getTokenTrace(conn, NOW, token);
    expect(trace!.points.map((point) => point.t)).toEqual(downsample(rows.map((row) => row.observedAt), TRACE_MAX_POINTS));
  });
});
