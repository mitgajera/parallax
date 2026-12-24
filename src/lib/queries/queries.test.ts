import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { insertSnapshots, syncRegistry, type SnapshotRow } from "@/lib/db/repo";
import { connectTestDb, resetTables } from "@/lib/db/test-db";
import type { Asset } from "@/lib/domain/types";
import { bucketize, bucketSessions, BUCKET_MS, hasEnoughHistory, openBands, rangeOptions, sessionShadingRanges } from "@/components/asset/history-logic";
import { gapSpark } from "@/lib/share/content";
import { downsample } from "@/lib/gap-sparkline";
import { getGapSparkPoints } from "./gap-spark";
import { GAP_HISTORY_BUCKET_MINUTES, getAsset, getFirstSnapshotAt, getGapBuckets, getGapHistory, type GapPoint } from "./asset";
import { getBoardRows, getBoardTokenMeta, getLastRecordedAt, getLatestBoardRows } from "./board";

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
      snap(TSLAX, "tesla", 60 * 24 * 8, { liquidityUsd: 9_999_999 }),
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

  it("reads token names fresh when a cached list is missing a recorded token", async () => {
    await insertSnapshots(conn, [snap(NVDAX, "nvidia", 5, {}), snap(TSLAX, "tesla", 5, {})]);
    const full = await getBoardRows(conn, NOW);
    const stale = async () => (await getBoardTokenMeta(conn)).filter((token) => token.mint !== TSLAX);
    expect(await getBoardRows(conn, NOW, NOW, stale)).toEqual(full);
    expect(full.map((r) => r.mint).sort()).toEqual([NVDAX, TSLAX].sort());
  });

  it("keeps showing the last recorded board when the recorder has paused", async () => {
    await insertSnapshots(conn, [snap(NVDAX, "nvidia", 60 * 24 * 8, { tokenPriceUsd: 150 }), snap(TSLAX, "tesla", 60 * 24 * 16, {})]);
    expect(await getBoardRows(conn, NOW)).toEqual([]);
    const rows = await getLatestBoardRows(conn, NOW);
    expect(rows.map((r) => r.mint)).toEqual([NVDAX]);
    expect(rows[0]).toMatchObject({ verdict: "drift", driftReason: "stale_token" });
    expect(rows[0]).toMatchObject({ tokenPriceUsd: 150, observedAt: NOW - 8 * 24 * 60 * 60_000 });
  });

  it("lists a token priced days ago but never calls its old gap tradable", async () => {
    await insertSnapshots(conn, [snap(NVDAX, "nvidia", 5, {}), snap(TSLAX, "tesla", 60 * 24 * 3, { gapPct: 1.5 })]);
    const rows = await getBoardRows(conn, NOW);
    expect(rows.find((r) => r.mint === NVDAX)).toMatchObject({ verdict: "premium" });
    expect(rows.find((r) => r.mint === TSLAX)).toMatchObject({ gapPct: 1.5, verdict: "drift", driftReason: "stale_token" });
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
      snap(NVDAON, "nvidia", 4, { gapPct: 61, verdict: "drift", driftReason: "implausible_gap" }),
    ]);
    const history = await getGapHistory(conn, "nvidia", NOW);
    expect(history).toEqual([
      { t: NOW - 20 * 60_000, mint: NVDAX, gapPct: -1, session: "open", n: 1, sum: -1 },
      { t: NOW - 5 * 60_000, mint: NVDAON, gapPct: 0.5, session: "closed", n: 1, sum: 0.5 },
    ]);
  });

  async function chartsLikeRaw(raw: GapPoint[], mints: string[]) {
    const history = await getGapHistory(conn, "nvidia", NOW);
    expect(history.map((p) => p.t)).toEqual([...history.map((p) => p.t)].sort((x, y) => x - y));
    for (const mint of mints) {
      const got = bucketize(history.filter((p) => p.mint === mint), NOW);
      const want = bucketize(raw.filter((p) => p.mint === mint), NOW);
      expect(got.map((x) => x.k)).toEqual(want.map((x) => x.k));
      got.forEach((x, i) => expect(x.g).toBeCloseTo(want[i].g, 9));
      expect(gapSpark(history, mint, NOW)).toEqual(gapSpark(raw, mint, NOW));
      expect(history.filter((p) => p.mint === mint).at(-1)).toMatchObject(raw.filter((p) => p.mint === mint).at(-1)!);
    }
    expect(openBands(history)).toEqual(openBands(raw));
    expect(sessionShadingRanges(history)).toEqual(sessionShadingRanges(raw));
    expect(bucketSessions(history)).toEqual(bucketSessions(raw));
    expect(rangeOptions(history, NOW)).toEqual(rangeOptions(raw, NOW));
    expect(hasEnoughHistory(history)).toBe(hasEnoughHistory(raw));
    return history;
  }

  it("sends the first and last minute per token per chart bucket and charts the same as the raw minutes", async () => {
    const raw: GapPoint[] = [];
    const rows: SnapshotRow[] = [];
    for (let m = 6 * 60; m >= 0; m--) {
      for (const mint of [NVDAX, NVDAON]) {
        if (mint === NVDAON && m % 7 === 0) continue;
        if (mint === NVDAX && m <= 200 && m > 174) continue;
        const gapPct = Math.round(Math.sin(m / 9 + (mint === NVDAX ? 0 : 1)) * 1000) / 1000;
        const session = m > 5 * 60 ? "pre" : "open";
        rows.push(snap(mint, "nvidia", m, { gapPct, session }));
        raw.push({ t: NOW - m * 60_000, mint, gapPct, session });
      }
    }
    await insertSnapshots(conn, rows);
    const history = await chartsLikeRaw(raw, [NVDAX, NVDAON]);
    expect(history.length).toBeLessThan(raw.length / 5);
    expect(GAP_HISTORY_BUCKET_MINUTES * 60_000).toBe(BUCKET_MS);
  });

  it("keeps range options and early history for a thin single-token series", async () => {
    const raw: GapPoint[] = [];
    const rows: SnapshotRow[] = [];
    for (let m = 100; m >= 0; m -= 2) {
      rows.push(snap(NVDAX, "nvidia", m, { gapPct: m / 100 }));
      raw.push({ t: NOW - m * 60_000, mint: NVDAX, gapPct: m / 100, session: "open" });
    }
    await insertSnapshots(conn, rows);
    await chartsLikeRaw(raw, [NVDAX]);
    await resetTables(conn);
    await syncRegistry(conn, registry);
    await insertSnapshots(conn, [snap(NVDAX, "nvidia", 3, { gapPct: 1 }), snap(NVDAX, "nvidia", 1, { gapPct: 2 })]);
    expect(hasEnoughHistory(await getGapHistory(conn, "nvidia", NOW))).toBe(true);
  });

  it("sends the spark API only the rows downsample keeps, with the same result as the raw minutes", async () => {
    const rows: SnapshotRow[] = [];
    const raw: { t: number; gapPct: number; open: boolean }[] = [];
    for (let m = 6 * 60; m >= 0; m--) {
      if (m % 11 === 0) continue;
      const implausible = m === 37;
      const gapPct = implausible ? 70 : Math.round(Math.cos(m / 13) * 1000) / 1000;
      const session = m > 200 ? "closed" : "open";
      rows.push(snap(NVDAX, "nvidia", m, implausible ? { gapPct, verdict: "drift", driftReason: "implausible_gap", session } : { gapPct, session }));
      if (!implausible) raw.push({ t: NOW - m * 60_000, gapPct, open: session === "open" });
    }
    rows.push(snap(NVDAON, "nvidia", 3, { gapPct: 5 }));
    await insertSnapshots(conn, rows);
    const got = await getGapSparkPoints(conn, NVDAX, NOW);
    expect(got).toEqual(downsample(raw));
    expect(got.length).toBeLessThanOrEqual(13);
  });

  it("averages only the majority session per bucket, never marks a tie open, and skips implausible gaps", async () => {
    await insertSnapshots(conn, [
      snap(NVDAX, "nvidia", 180, { gapPct: 9 }),
      snap(NVDAX, "nvidia", 22, { gapPct: -1, session: "closed" }),
      snap(NVDAX, "nvidia", 18, { gapPct: -2 }),
      snap(NVDAX, "nvidia", 16, { gapPct: -3 }),
      snap(NVDAX, "nvidia", 12, { gapPct: -4 }),
      snap(NVDAX, "nvidia", 11, { gapPct: 48, verdict: "drift", driftReason: "implausible_gap" }),
      snap(NVDAX, "nvidia", 10, { gapPct: null, verdict: null }),
      snap(NVDAON, "nvidia", 5, { gapPct: 0.5, session: "pre" }),
      snap(NVDAON, "nvidia", 3, { gapPct: 0.9, session: "open" }),
      snap(TSLAX, "tesla", 5, { gapPct: 3 }),
    ]);
    const quarter = 15 * 60_000;
    const rows = await getGapBuckets(conn, "nvidia", NOW - 60 * 60_000, NOW, quarter);
    expect(rows).toEqual([
      { mint: NVDAX, k: NOW - 2 * quarter, g: -2.5, session: "open" },
      { mint: NVDAX, k: NOW - quarter, g: -4, session: "open" },
      { mint: NVDAON, k: NOW - quarter, g: 0.5, session: "pre" },
    ]);
    expect(await getFirstSnapshotAt(conn, "nvidia")).toBe(NOW - 180 * 60_000);
    expect(await getFirstSnapshotAt(conn, "does-not-exist")).toBeNull();
    await expect(getGapBuckets(conn, "nvidia", 0, NOW, 90_000)).rejects.toThrow(RangeError);
  });
});
