import { afterAll, beforeEach, describe, expect, it } from "vitest";
import type { Asset } from "@/lib/domain/types";
import {
  acquireLease,
  getReferences,
  getState,
  insertSnapshots,
  releaseLease,
  setState,
  syncRegistry,
  upsertReferences,
  type SnapshotRow,
} from "./repo";
import { connectTestDb, resetTables } from "./test-db";

const db = await connectTestDb("test_repo");

const nvidia: Asset = {
  rwaId: "nvidia",
  name: "Nvidia",
  ticker: "NVDA",
  assetClass: "stock",
  referenceSymbol: "NVDA",
  tokens: [
    { coinId: "nvidia-xstock", symbol: "nvdax", issuerId: "xstocks-ecosystem", issuerName: "xStocks", mint: "Xsc9qvGR1efVDFGLrVsmkzv3qi45LTBjeUKSPmx9qEh" },
    { coinId: "nvidia-ondo-tokenized-stock", symbol: "nvdaon", issuerId: "ondo-tokenized-assets", issuerName: "Ondo Finance", mint: "gEGtLTPNQ7jcg25zTetkbmF7teoDLcrfTnQfmn2ondo" },
  ],
};

function snapshot(overrides: Partial<SnapshotRow> = {}): SnapshotRow {
  return {
    observedAt: Date.UTC(2026, 11, 4, 15, 0),
    mint: nvidia.tokens[0].mint,
    rwaId: "nvidia",
    tokenPriceUsd: 153.43,
    multiplier: 1.0028,
    liquidityUsd: 2_900_000,
    stockRefPrice: 153.5,
    referenceSymbol: "NVDA",
    referencePrice: 156.67,
    referenceObservedAt: Date.UTC(2026, 11, 4, 14, 59),
    referenceSource: "finnhub",
    session: "open",
    closedReason: null,
    gapPct: -2.068,
    verdict: "premium",
    driftReason: null,
    ...overrides,
  };
}

describe.runIf(db)("repo (requires local Postgres: pnpm db:up)", () => {
  const conn = db!;

  beforeEach(() => resetTables(conn));
  afterAll(() => conn.end({ timeout: 5 }));

  it("syncs the registry and updates it in place", async () => {
    await syncRegistry(conn, [nvidia]);
    await syncRegistry(conn, [{ ...nvidia, name: "NVIDIA Corp", tokens: [{ ...nvidia.tokens[0], symbol: "NVDAx" }] }]);
    const [asset] = await conn`SELECT name FROM assets WHERE rwa_id = 'nvidia'`;
    const tokens = await conn`SELECT mint, symbol FROM asset_tokens ORDER BY mint`;
    expect(asset.name).toBe("NVIDIA Corp");
    expect(tokens).toHaveLength(2);
    expect(tokens.find((t) => t.mint === nvidia.tokens[0].mint)?.symbol).toBe("NVDAx");
  });

  it("upserts and reads reference quotes with epoch ms timestamps", async () => {
    const observedAt = Date.UTC(2026, 11, 3, 21, 0);
    await upsertReferences(conn, [
      { symbol: "NVDA", price: 156.67, open: 157.03, previousClose: 152.55, observedAt, source: "finnhub", fetchedAt: observedAt + 1_000 },
    ]);
    await upsertReferences(conn, [
      { symbol: "NVDA", price: 158, open: null, previousClose: null, observedAt: observedAt + 60_000, source: "finnhub", fetchedAt: observedAt + 61_000 },
    ]);
    const refs = await getReferences(conn, ["NVDA", "TSLA"]);
    expect(refs.size).toBe(1);
    expect(refs.get("NVDA")).toEqual({
      symbol: "NVDA",
      price: 158,
      open: null,
      previousClose: null,
      observedAt: observedAt + 60_000,
      source: "finnhub",
      fetchedAt: observedAt + 61_000,
    });
  });

  it("inserts snapshots and enforces known mints and valid sessions", async () => {
    await syncRegistry(conn, [nvidia]);
    expect(await insertSnapshots(conn, [snapshot(), snapshot({ mint: nvidia.tokens[1].mint, verdict: "drift", driftReason: "market_closed", session: "closed", closedReason: "overnight" })])).toBe(2);
    const [{ count }] = await conn`SELECT count(*)::int AS count FROM snapshots`;
    expect(count).toBe(2);
    await expect(insertSnapshots(conn, [snapshot({ mint: "UnknownMint1111111111111111111111111111111" })])).rejects.toThrow();
    await expect(insertSnapshots(conn, [snapshot({ session: "lunch" })])).rejects.toThrow();
    await expect(insertSnapshots(conn, [snapshot({ tokenPriceUsd: 0 })])).rejects.toThrow();
  });

  it("returns 0 for empty inserts without touching the database", async () => {
    expect(await insertSnapshots(conn, [])).toBe(0);
    await expect(upsertReferences(conn, [])).resolves.toBeUndefined();
    expect((await getReferences(conn, [])).size).toBe(0);
  });

  it("stores and reads recorder state", async () => {
    expect(await getState(conn, "cursor")).toBeNull();
    await setState(conn, "cursor", { slice: 3 });
    await setState(conn, "cursor", { slice: 4 });
    expect(await getState(conn, "cursor")).toEqual({ slice: 4 });
  });

  it("grants a lease to one holder until it expires or is released", async () => {
    const now = Date.UTC(2026, 11, 4, 15, 0);
    expect(await acquireLease(conn, "recorder", "a", 90_000, now)).toBe(true);
    expect(await acquireLease(conn, "recorder", "b", 90_000, now + 1_000)).toBe(false);
    expect(await acquireLease(conn, "recorder", "b", 90_000, now + 90_000)).toBe(true);
    await releaseLease(conn, "recorder", "a");
    expect(await acquireLease(conn, "recorder", "c", 90_000, now + 91_000)).toBe(false);
    await releaseLease(conn, "recorder", "b");
    expect(await acquireLease(conn, "recorder", "c", 90_000, now + 92_000)).toBe(true);
  });
});
