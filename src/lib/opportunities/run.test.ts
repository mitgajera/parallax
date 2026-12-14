import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { acquireLease, getState, insertSnapshots, setState, syncRegistry, upsertReferences, type SnapshotRow } from "@/lib/db/repo";
import { connectTestDb, resetTables } from "@/lib/db/test-db";
import type { Asset, LadderPoint } from "@/lib/domain/types";
import { getOpportunities } from "@/lib/queries/opportunities";
import type { LadderRequest, LadderResult, PriceResult } from "@/lib/sources/jupiter/client";
import { upsertOpportunity } from "./repo";
import { EDGES_LEASE_NAME, LAST_COMPUTED_KEY, runEdges, type EdgesDeps } from "./run";

const db = await connectTestDb("test_edges");

const OPEN = Date.parse("2026-12-03T16:00:00Z");
const SATURDAY = Date.parse("2026-12-05T16:00:00Z");
const NVDAX = "Xsc9qvGR1efVDFGLrVsmkzv3qi45LTBjeUKSPmx9qEh";
const NVDAON = "gEGtLTPNQ7jcg25zTetkbmF7teoDLcrfTnQfmn2ondo";
const AAPLX = "XsbEhLAtcf6HdfpFZ5xEMdqW8nfAvcsP5bdudRLJzJp";

const registry: Asset[] = [
  {
    rwaId: "nvidia",
    name: "Nvidia",
    ticker: "NVDA",
    assetClass: "stock",
    referenceSymbol: "NVDA",
    tokens: [
      { coinId: "nvidia-xstock", symbol: "NVDAX", issuerId: "xstocks-ecosystem", issuerName: "xStocks", mint: NVDAX },
      { coinId: "nvidia-ondo", symbol: "NVDAON", issuerId: "ondo-tokenized-assets", issuerName: "Ondo Finance", mint: NVDAON },
    ],
  },
  {
    rwaId: "apple",
    name: "Apple",
    ticker: "AAPL",
    assetClass: "stock",
    referenceSymbol: "AAPL",
    tokens: [{ coinId: "apple-xstock", symbol: "AAPLX", issuerId: "xstocks-ecosystem", issuerName: "xStocks", mint: AAPLX }],
  },
];

function snapshot(mint: string, rwaId: string, symbol: string, overrides: Partial<SnapshotRow> = {}): SnapshotRow {
  return {
    observedAt: OPEN - 60_000,
    mint,
    rwaId,
    tokenPriceUsd: 99,
    multiplier: null,
    liquidityUsd: 2_000_000,
    stockRefPrice: null,
    referenceSymbol: symbol,
    referencePrice: 100,
    referenceObservedAt: OPEN - 30_000,
    referenceSource: "finnhub",
    session: "open",
    closedReason: null,
    gapPct: -1,
    verdict: "premium",
    driftReason: null,
    ...overrides,
  };
}

const BUY: LadderPoint[] = [
  { sizeUsd: 100, effectivePricePerShareUsd: 99 },
  { sizeUsd: 1_000, effectivePricePerShareUsd: 99.2 },
  { sizeUsd: 5_000, effectivePricePerShareUsd: 99.6 },
  { sizeUsd: 20_000, effectivePricePerShareUsd: 100.5 },
];
const SELL: LadderPoint[] = [
  { sizeUsd: 100, effectivePricePerShareUsd: 98.8 },
  { sizeUsd: 1_000, effectivePricePerShareUsd: 98.6 },
  { sizeUsd: 5_000, effectivePricePerShareUsd: 98 },
  { sizeUsd: 20_000, effectivePricePerShareUsd: 97 },
];

function priceResult(mint: string, now: number): PriceResult {
  return {
    token: { mint, pricePerShareUsd: 98.9, multiplier: null, decimals: 8, liquidityUsd: 2_000_000, observedAt: now, source: "jupiter" },
    stockReference: null,
  };
}

type LadderFn = (request: LadderRequest) => Promise<LadderResult>;

function fakeJupiter(ladder?: LadderFn) {
  return {
    getPrices: vi.fn(async (mints: string[], now: number) => new Map(mints.map((m) => [m, priceResult(m, now)]))),
    buildLadder: vi.fn<LadderFn>(
      ladder ??
        (async (request) => ({
          points: request.side === "buy" ? BUY : SELL,
          routers: [request.side === "buy" ? "metis" : "jupiterz"],
          skipped: [],
        })),
    ),
  };
}

function deps(overrides: Partial<EdgesDeps> = {}): EdgesDeps {
  return { db: db!, registry, jupiter: fakeJupiter(), holder: "test", clock: () => 0, ...overrides };
}

describe.runIf(db)("runEdges (requires local Postgres: pnpm db:up)", { timeout: 30_000 }, () => {
  const conn = db!;

  beforeEach(async () => {
    await resetTables(conn);
    await syncRegistry(conn, registry);
  });
  afterAll(() => conn.end({ timeout: 5 }));

  it("stores a full opportunity row that the read query returns", async () => {
    await insertSnapshots(conn, [snapshot(NVDAX, "nvidia", "NVDA")]);
    const d = deps();
    const result = await runEdges(d, OPEN);
    expect(result).toMatchObject({ status: "ok", candidates: 1, attempted: 1, stored: 1, upstreamErrors: 0, budgetExhausted: false });

    const ladderCalls = (d.jupiter.buildLadder as ReturnType<typeof fakeJupiter>["buildLadder"]).mock.calls.map(([r]) => r);
    expect(ladderCalls.map((r) => r.side)).toEqual(["buy", "sell"]);
    expect(ladderCalls[0]).toMatchObject({ tokenMint: NVDAX, tokenDecimals: 8, tokenPricePerShareUsd: 98.9, sizesUsd: [100, 1_000, 5_000, 20_000] });

    const [opportunity] = await getOpportunities(conn, OPEN);
    const mid = (99 + 98.8) / 2;
    expect(opportunity).toMatchObject({
      mint: NVDAX,
      rwaId: "nvidia",
      ticker: "NVDA",
      tokenSymbol: "NVDAX",
      issuerName: "xStocks",
      computedAt: OPEN,
      snapshotObservedAt: OPEN - 60_000,
      session: "open",
      side: "buy_token",
      referenceSymbol: "NVDA",
      referencePrice: 100,
      referenceObservedAt: OPEN - 30_000,
      maxSizeUsd: 1_000,
      routers: ["jupiterz", "metis"],
    });
    expect(opportunity.tokenMidUsd).toBeCloseTo(mid, 12);
    expect(opportunity.grossPct).toBeCloseTo((100 / mid - 1) * 100, 12);
    expect(opportunity.ladder).toHaveLength(4);
    expect(opportunity.bestNetPct).toBeCloseTo(opportunity.ladder[0].netPct, 12);
  });

  it("uses a newer stored reference over the one captured in the snapshot", async () => {
    await insertSnapshots(conn, [snapshot(NVDAX, "nvidia", "NVDA")]);
    await upsertReferences(conn, [
      { symbol: "NVDA", price: 101, open: null, previousClose: null, observedAt: OPEN - 20_000, source: "finnhub", fetchedAt: OPEN - 15_000 },
    ]);
    await runEdges(deps(), OPEN);
    const [opportunity] = await getOpportunities(conn, OPEN);
    expect(opportunity.referencePrice).toBe(101);
    expect(opportunity.referenceObservedAt).toBe(OPEN - 20_000);
  });

  it("hides an opportunity once a newer snapshot shows its gap gone", async () => {
    await insertSnapshots(conn, [snapshot(NVDAX, "nvidia", "NVDA")]);
    await runEdges(deps(), OPEN);
    expect((await getOpportunities(conn, OPEN)).map((o) => o.mint)).toEqual([NVDAX]);

    await insertSnapshots(conn, [snapshot(NVDAX, "nvidia", "NVDA", { observedAt: OPEN, tokenPriceUsd: 100.5, gapPct: 0.5 })]);
    expect(await getOpportunities(conn, OPEN + 1_000)).toEqual([]);
  });

  it("deletes rows for mints that stopped being candidates and rows older than 15 minutes", async () => {
    await insertSnapshots(conn, [
      snapshot(NVDAX, "nvidia", "NVDA"),
      snapshot(AAPLX, "apple", "AAPL"),
      snapshot(NVDAON, "nvidia", "NVDA", { liquidityUsd: 4_000 }),
    ]);
    await runEdges(deps(), OPEN);
    const [nvdax] = await getOpportunities(conn, OPEN);
    await upsertOpportunity(conn, { ...nvdax, mint: NVDAON });
    expect((await getOpportunities(conn, OPEN)).map((o) => o.mint).sort()).toEqual([AAPLX, NVDAX, NVDAON].sort());

    await insertSnapshots(conn, [snapshot(AAPLX, "apple", "AAPL", { observedAt: OPEN, verdict: "drift", driftReason: "stale_reference" })]);
    const later = OPEN + 60_000;
    const result = await runEdges(deps({ jupiter: fakeJupiter(async () => ({ points: [], routers: [], skipped: [] })) }), later);
    expect(result).toMatchObject({ status: "ok", candidates: 1, pruned: 2 });
    expect((await getOpportunities(conn, later)).map((o) => o.mint)).toEqual([]);

  });

  it("expires a row that is still a candidate once it is more than 15 minutes old", async () => {
    await insertSnapshots(conn, [snapshot(NVDAX, "nvidia", "NVDA")]);
    await runEdges(deps(), OPEN);
    const fresh = (at: number) => snapshot(NVDAX, "nvidia", "NVDA", { observedAt: at - 30_000, referenceObservedAt: at - 30_000 });

    const atLimit = OPEN + 15 * 60_000;
    await insertSnapshots(conn, [fresh(atLimit)]);
    expect(await runEdges(deps({ timeBudgetMs: 0 }), atLimit)).toMatchObject({ candidates: 1, attempted: 0, pruned: 0, budgetExhausted: true });
    expect(await conn`SELECT mint FROM opportunities`).toHaveLength(1);

    const past = atLimit + 1;
    await insertSnapshots(conn, [fresh(past)]);
    expect(await runEdges(deps({ timeBudgetMs: 0 }), past)).toMatchObject({ candidates: 1, pruned: 1 });
    expect(await conn`SELECT mint FROM opportunities`).toHaveLength(0);
  });

  it("stores nothing and removes the old row when a ladder is empty or the book is crossed", async () => {
    await insertSnapshots(conn, [snapshot(NVDAX, "nvidia", "NVDA")]);
    await runEdges(deps(), OPEN);
    expect(await getOpportunities(conn, OPEN)).toHaveLength(1);

    const emptySell = fakeJupiter(async (r) => ({ points: r.side === "buy" ? BUY : [], routers: [], skipped: [] }));
    expect(await runEdges(deps({ jupiter: emptySell }), OPEN + 1_000)).toMatchObject({ stored: 0, dropped: 1 });
    expect(await getOpportunities(conn, OPEN)).toHaveLength(0);

    const crossed = fakeJupiter(async (r) => ({
      points: [{ sizeUsd: 100, effectivePricePerShareUsd: r.side === "buy" ? 98 : 99 }],
      routers: [],
      skipped: [],
    }));
    expect(await runEdges(deps({ jupiter: crossed }), OPEN + 2_000)).toMatchObject({ stored: 0 });
    expect(await getOpportunities(conn, OPEN)).toHaveLength(0);
  });

  it("round-robins across runs within the time budget, least recently computed first", async () => {
    await insertSnapshots(conn, [
      snapshot(NVDAX, "nvidia", "NVDA", { gapPct: -2 }),
      snapshot(AAPLX, "apple", "AAPL", { gapPct: -1 }),
    ]);
    const steppedClock = () => {
      const readings = [0, 0, 41_000];
      return () => readings.shift() ?? 41_000;
    };
    expect(await runEdges(deps({ clock: steppedClock() }), OPEN)).toMatchObject({ candidates: 2, attempted: 1, stored: 1, budgetExhausted: true });
    expect((await getOpportunities(conn, OPEN)).map((o) => o.mint)).toEqual([NVDAX]);
    expect(await getState<Record<string, number>>(conn, LAST_COMPUTED_KEY)).toEqual({ [NVDAX]: OPEN });

    expect(await runEdges(deps({ clock: steppedClock() }), OPEN + 60_000)).toMatchObject({ attempted: 1, stored: 1 });
    expect((await getOpportunities(conn, OPEN + 60_000)).map((o) => o.mint).sort()).toEqual([AAPLX, NVDAX].sort());
    expect(await getState<Record<string, number>>(conn, LAST_COMPUTED_KEY)).toEqual({ [NVDAX]: OPEN, [AAPLX]: OPEN + 60_000 });
  });

  it("stops on an upstream error and keeps the previous row for that mint", async () => {
    await insertSnapshots(conn, [snapshot(NVDAX, "nvidia", "NVDA", { gapPct: -2 }), snapshot(AAPLX, "apple", "AAPL")]);
    await runEdges(deps(), OPEN);
    const failing = fakeJupiter(async () => {
      throw new Error("HTTP 503");
    });
    const result = await runEdges(deps({ jupiter: failing }), OPEN + 60_000);
    expect(result).toMatchObject({ attempted: 1, stored: 0, upstreamErrors: 1 });
    expect(failing.buildLadder).toHaveBeenCalledTimes(1);
    expect(await getOpportunities(conn, OPEN + 60_000)).toHaveLength(2);
  });

  it("finds no candidates and clears rows once the market is closed", async () => {
    await insertSnapshots(conn, [snapshot(NVDAX, "nvidia", "NVDA")]);
    await runEdges(deps(), OPEN);
    await insertSnapshots(conn, [snapshot(NVDAX, "nvidia", "NVDA", { observedAt: SATURDAY - 60_000, referenceObservedAt: SATURDAY - 60_000 })]);
    const jupiter = fakeJupiter();
    expect(await runEdges(deps({ jupiter }), SATURDAY)).toMatchObject({ candidates: 0, attempted: 0, pruned: 1 });
    expect(jupiter.getPrices).not.toHaveBeenCalled();
    expect(await conn`SELECT mint FROM opportunities`).toHaveLength(0);
  });

  it("hides stored rows at read time once the session for that asset is no longer open", async () => {
    await insertSnapshots(conn, [snapshot(NVDAX, "nvidia", "NVDA")]);
    await runEdges(deps(), OPEN);
    expect(await getOpportunities(conn, OPEN)).toHaveLength(1);
    const afterClose = Date.parse("2026-12-03T21:05:00Z");
    await conn`UPDATE opportunities SET computed_at = ${new Date(afterClose - 60_000)}`;
    expect(await getOpportunities(conn, afterClose)).toHaveLength(0);
    await setState(conn, "holidays", { fetchedAt: OPEN, holidays: [{ date: "2026-12-03", tradingHours: null }] });
    expect(await getOpportunities(conn, OPEN)).toHaveLength(0);
  });

  it("skips the run while another holder has the lease", async () => {
    expect(await acquireLease(conn, EDGES_LEASE_NAME, "other", 90_000, OPEN)).toBe(true);
    const jupiter = fakeJupiter();
    expect(await runEdges(deps({ jupiter }), OPEN)).toEqual({ status: "locked" });
    expect(jupiter.getPrices).not.toHaveBeenCalled();
  });
});
