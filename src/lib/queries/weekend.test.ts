import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { insertSnapshots, setState, syncRegistry, type SnapshotRow } from "@/lib/db/repo";
import { connectTestDb, resetTables } from "@/lib/db/test-db";
import type { Asset } from "@/lib/domain/types";
import { getWeekendSignal } from "./weekend";

const db = await connectTestDb("test_weekend");

const FRI_CLOSE = Date.parse("2026-12-04T21:00:00Z");
const MON_OPEN = Date.parse("2026-12-07T14:30:00Z");
const NVDAX = "Xsc9qvGR1efVDFGLrVsmkzv3qi45LTBjeUKSPmx9qEh";
const NVDAON = "gEGtLTPNQ7jcg25zTetkbmF7teoDLcrfTnQfmn2ondo";
const GOLD = "5GgRAEmv8ZxF2PR5hY72Qs5x1bnQ6UK2RbTPoqJ3wSwW";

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
    rwaId: "gold",
    name: "Gold",
    ticker: "XAU",
    assetClass: "commodity",
    referenceSymbol: "XAU",
    tokens: [{ coinId: "pax-gold", symbol: "PAXG", issuerId: "p", issuerName: "Paxos", mint: GOLD }],
  },
];

function snap(mint: string, at: number, overrides: Partial<SnapshotRow> = {}): SnapshotRow {
  return {
    observedAt: at,
    mint,
    rwaId: mint === GOLD ? "gold" : "nvidia",
    tokenPriceUsd: 140,
    multiplier: null,
    liquidityUsd: 500_000,
    stockRefPrice: null,
    referenceSymbol: mint === GOLD ? "XAU" : "NVDA",
    referencePrice: 138.81,
    referenceObservedAt: FRI_CLOSE,
    referenceSource: "finnhub",
    referenceOpen: null,
    referencePreviousClose: null,
    session: "closed",
    closedReason: "weekend",
    gapPct: null,
    verdict: "drift",
    driftReason: "market_closed",
    ...overrides,
  };
}

const min = 60_000;

describe.runIf(db)("getWeekendSignal (requires local Postgres: pnpm db:up)", () => {
  const conn = db!;

  beforeEach(async () => {
    await resetTables(conn);
    await syncRegistry(conn, registry);
    await setState(conn, "holidays", { holidays: [] });
    await insertSnapshots(conn, [
      snap(NVDAX, FRI_CLOSE - 50 * min, { tokenPriceUsd: 150, session: "open", referenceObservedAt: FRI_CLOSE - 50 * min }),
      snap(NVDAX, FRI_CLOSE + 4 * min, { tokenPriceUsd: 140 }),
      snap(NVDAON, FRI_CLOSE + 10 * min, { tokenPriceUsd: 141, liquidityUsd: 3_000 }),
      snap(GOLD, FRI_CLOSE + 2 * min, { tokenPriceUsd: 4000 }),
      snap(NVDAX, MON_OPEN - 100 * min, { tokenPriceUsd: 120 }),
      snap(NVDAX, MON_OPEN - 3 * min, { tokenPriceUsd: 133 }),
      snap(NVDAON, MON_OPEN - 20 * min, { tokenPriceUsd: 135, liquidityUsd: 3_000 }),
      snap(GOLD, MON_OPEN - 3 * min, { tokenPriceUsd: 4100 }),
      snap(NVDAX, MON_OPEN + 3 * min, {
        tokenPriceUsd: 131,
        session: "open",
        referencePrice: 128.07,
        referenceObservedAt: MON_OPEN + 2 * min,
        referenceOpen: 133.375,
        referencePreviousClose: 138.81,
      }),
    ]);
  });
  afterAll(() => conn.end({ timeout: 5 }));

  it("scores last weekend from the token move into Monday's open", async () => {
    const data = await getWeekendSignal(conn, Date.parse("2026-12-09T15:00:00Z"));
    expect(data.weekends).toHaveLength(1);
    const [weekend] = data.weekends;
    expect(weekend.closure).toMatchObject({ closeDate: "2026-12-04", openDate: "2026-12-07" });
    expect(weekend.phase).toBe("scored");
    expect(weekend.rows).toHaveLength(1);
    const [row] = weekend.rows;
    expect(row).toMatchObject({ status: "scored", mint: NVDAX, issuerCount: 2, fridayClose: 138.81, actualOpen: 133.375 });
    if (row.status !== "scored") return;
    expect(row.impliedOpen).toBeCloseTo((138.81 * 120) / 140, 8);
    expect(weekend.summary.scored).toBe(1);
    expect(data.nextClosure).toMatchObject({ closeDate: "2026-12-11", openDate: "2026-12-14" });
  });

  it("shows a live forecast during the weekend using the latest token price", async () => {
    const data = await getWeekendSignal(conn, MON_OPEN - 60 * min);
    const [weekend] = data.weekends;
    expect(weekend.phase).toBe("live");
    expect(weekend.closeRecorded).toBe(true);
    const [row] = weekend.rows;
    expect(row).toMatchObject({ status: "pending", fridayClose: 138.81, tokenLatestAt: MON_OPEN - 100 * min });
    if (row.status !== "pending") return;
    expect(row.impliedMovePct).toBeCloseTo((120 / 140 - 1) * 100, 8);
  });

  it("waits for Monday's open quote before scoring", async () => {
    const data = await getWeekendSignal(conn, MON_OPEN + 1 * min);
    expect(data.weekends[0].phase).toBe("awaiting_open");
    expect(data.weekends[0].rows[0].status).toBe("pending");
  });

  it("reports a missing Friday close when nothing was recorded around the close", async () => {
    const nextClose = Date.parse("2026-12-11T21:00:00Z");
    await insertSnapshots(conn, [
      snap(NVDAX, nextClose - 8 * 60 * min, { tokenPriceUsd: 150, session: "open", referenceObservedAt: nextClose - 8 * 60 * min }),
      snap(NVDAX, nextClose + 8 * 60 * min, { tokenPriceUsd: 144, referenceObservedAt: nextClose }),
    ]);
    const data = await getWeekendSignal(conn, nextClose + 9 * 60 * min);
    const [weekend, previous] = data.weekends;
    expect(weekend.closure).toMatchObject({ closeDate: "2026-12-11" });
    expect(weekend.phase).toBe("live");
    expect(weekend.closeRecorded).toBe(false);
    expect(weekend.rows).toEqual([]);
    expect(previous).toMatchObject({ closeRecorded: true, phase: "scored" });
  });

  it("has nothing to show before any weekend was recorded", async () => {
    const data = await getWeekendSignal(conn, FRI_CLOSE - 60 * min);
    expect(data.weekends).toEqual([]);
    expect(data.nextClosure).toMatchObject({ closeDate: "2026-12-04" });
  });
});
