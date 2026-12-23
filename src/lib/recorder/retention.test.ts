import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { getState, insertSnapshots, setState, syncRegistry, type SnapshotRow } from "@/lib/db/repo";
import { connectTestDb, resetTables } from "@/lib/db/test-db";
import type { Asset } from "@/lib/domain/types";
import { MAX_WEEKENDS } from "@/lib/weekend/windows";
import { keptWeekendWindows, pruneIfDue, pruneSnapshots, RETENTION_MS } from "./retention";

const NOW = Date.parse("2026-12-23T15:00:00Z");
const FRI_DEC_11_CLOSE = Date.parse("2026-12-11T21:00:00Z");
const MON_DEC_14_OPEN = Date.parse("2026-12-14T14:30:00Z");
const HOUR = 60 * 60_000;
const MINT = "Xsc9qvGR1efVDFGLrVsmkzv3qi45LTBjeUKSPmx9qEh";

describe("keptWeekendWindows", () => {
  it("keeps the close, lock and open windows of the most recent weekends", () => {
    const windows = keptWeekendWindows(NOW, []);
    expect(windows.length).toBe(MAX_WEEKENDS * 3);
    expect(windows).toContainEqual({ start: FRI_DEC_11_CLOSE - 35 * 60_000 - HOUR, end: FRI_DEC_11_CLOSE + 3 * 60 * 60_000 + HOUR });
    expect(windows).toContainEqual({ start: MON_DEC_14_OPEN - HOUR, end: MON_DEC_14_OPEN + 7 * 60 * 60_000 + HOUR });
    expect(windows).toContainEqual({ start: MON_DEC_14_OPEN - 15 * 60_000 - 90 * 60_000 - HOUR, end: MON_DEC_14_OPEN - 15 * 60_000 + HOUR });
  });

  it("ignores a closure that has not started yet", () => {
    const beforeFridayClose = Date.parse("2026-12-18T20:00:00Z");
    const windows = keptWeekendWindows(beforeFridayClose, []);
    expect(windows.every((window) => window.start < beforeFridayClose)).toBe(true);
  });
});

const db = await connectTestDb("test_retention");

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

function snap(observedAt: number): SnapshotRow {
  return {
    observedAt,
    mint: MINT,
    rwaId: "nvidia",
    tokenPriceUsd: 150,
    multiplier: null,
    liquidityUsd: 1_000,
    stockRefPrice: null,
    referenceSymbol: "NVDA",
    referencePrice: 152,
    referenceObservedAt: observedAt,
    referenceSource: "finnhub",
    session: "closed",
    closedReason: "weekend",
    gapPct: -1.3,
    verdict: "drift",
    driftReason: "market_closed",
  };
}

async function remaining(conn: NonNullable<typeof db>): Promise<number[]> {
  const rows = await conn<{ observed_at: Date }[]>`SELECT observed_at FROM snapshots ORDER BY observed_at`;
  return rows.map((row) => row.observed_at.getTime());
}

describe.runIf(db)("pruneSnapshots (requires local Postgres: pnpm db:up)", () => {
  const conn = db!;

  beforeEach(async () => {
    await resetTables(conn);
    await syncRegistry(conn, registry);
  });
  afterAll(() => conn.end({ timeout: 5 }));

  it("deletes old rows but keeps recent ones and the weekend windows", async () => {
    const recent = NOW - 24 * 60 * 60_000;
    const edge = NOW - RETENTION_MS + 60_000;
    const atClose = FRI_DEC_11_CLOSE + 10 * 60_000;
    const atOpen = MON_DEC_14_OPEN + 60 * 60_000;
    const sundayNoon = Date.parse("2026-12-13T17:00:00Z");
    const wednesday = Date.parse("2026-12-09T15:00:00Z");
    await insertSnapshots(conn, [recent, edge, atClose, atOpen, sundayNoon, wednesday].map(snap));

    const deleted = await pruneSnapshots(conn, NOW, [], NOW);

    expect(deleted).toBe(2);
    expect(await remaining(conn)).toEqual([atClose, atOpen, edge, recent]);
  });

  it("deletes every old row outside the windows", async () => {
    const old = Date.parse("2026-12-10T15:00:00Z");
    await insertSnapshots(conn, Array.from({ length: 25 }, (_, i) => snap(old + i * 1000)));
    expect(await pruneSnapshots(conn, NOW, [], NOW)).toBe(25);
    expect(await remaining(conn)).toEqual([]);
  });

  it("keeps the windows of committed weekends even when the calendar disagrees", async () => {
    const closeAt = Date.parse("2026-12-10T21:00:00Z");
    const openAt = Date.parse("2026-12-11T14:30:00Z");
    await conn`INSERT INTO weekend_commits (close_at, close_date, open_at, lock_at, payload, sha256, memo, status)
      VALUES (${new Date(closeAt)}, '2026-12-10', ${new Date(openAt)}, ${new Date(openAt - 15 * 60_000)}, '{}', ${"a".repeat(64)}, 'm', 'failed')`;
    const atClose = closeAt + 10 * 60_000;
    const between = Date.parse("2026-12-11T03:00:00Z");
    await insertSnapshots(conn, [snap(atClose), snap(between)]);
    expect(await pruneSnapshots(conn, NOW, [], NOW)).toBe(1);
    expect(await remaining(conn)).toEqual([atClose]);
  });

  it("never deletes rows from hours that are not summarised yet", async () => {
    const old = Date.parse("2026-12-10T15:00:00Z");
    const later = Date.parse("2026-12-10T17:30:00Z");
    await insertSnapshots(conn, [snap(old), snap(later)]);
    expect(await pruneSnapshots(conn, NOW, [], Date.parse("2026-12-10T16:00:00Z"))).toBe(1);
    expect(await remaining(conn)).toEqual([later]);
  });

  it("runs at most once an hour and only once holidays and summaries exist", async () => {
    await insertSnapshots(conn, [snap(Date.parse("2026-12-10T15:00:00Z"))]);
    expect(await pruneIfDue(conn, NOW)).toBeNull();

    await setState(conn, "holidays", { fetchedAt: NOW, holidays: [] });
    expect(await pruneIfDue(conn, NOW)).toBeNull();

    await setState(conn, "rolled_until", { until: NOW });
    expect(await pruneIfDue(conn, NOW)).toBe(1);
    expect(await getState(conn, "last_prune")).toEqual({ at: NOW, deleted: 1 });
    expect(await pruneIfDue(conn, NOW + 30 * 60_000)).toBeNull();
    expect(await pruneIfDue(conn, NOW + 60 * 60_000)).toBe(0);
  });
});
