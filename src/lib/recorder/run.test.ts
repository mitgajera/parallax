import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { acquireLease, getState } from "@/lib/db/repo";
import { connectTestDb, resetTables } from "@/lib/db/test-db";
import type { Asset, ReferenceQuote } from "@/lib/domain/types";
import type { PriceResult } from "@/lib/sources/jupiter/client";
import { DEFAULT_MAX_REFERENCE_AGE_MS } from "@/lib/pricing/gap";
import { LIQUID_SLICES } from "./plan";
import { foreignReferenceOf, LEASE_NAME, METALS_REFRESH_MS, runRecorder, type RecorderDeps } from "./run";

const db = await connectTestDb("test_recorder");

const OPEN = Date.parse("2026-12-03T16:00:00Z");
const SATURDAY = Date.parse("2026-12-05T16:00:00Z");
const NVDAX = "Xsc9qvGR1efVDFGLrVsmkzv3qi45LTBjeUKSPmx9qEh";
const NVDAON = "gEGtLTPNQ7jcg25zTetkbmF7teoDLcrfTnQfmn2ondo";
const GOLD = "XsDoVfqeBukxuZHWhdvWHBhgEHjGNst4MLodqsJHzoB";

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
    rwaId: "gold",
    name: "Gold",
    ticker: "GOLD",
    assetClass: "commodity",
    referenceSymbol: "XAU",
    tokens: [{ coinId: "tether-gold", symbol: "XAUT", issuerId: "tether-ecosystem", issuerName: "Tether", mint: GOLD }],
  },
];

function priceResult(mint: string, price: number, liquidityUsd: number, now: number): PriceResult {
  return {
    token: {
      mint,
      pricePerShareUsd: price,
      multiplier: mint === NVDAX ? { current: 1.0017, next: 1.0028, nextEffectiveAt: Date.parse("2026-12-02T01:30:00Z") } : null,
      decimals: 8,
      liquidityUsd,
      observedAt: now,
      source: "jupiter",
    },
    stockReference: mint === NVDAX ? { price: 156.5, observedAt: now } : null,
  };
}

let clock = 0;

function deps(overrides: Partial<RecorderDeps> = {}): RecorderDeps {
  const nvdaQuote = (now: number): ReferenceQuote => ({ symbol: "NVDA", price: 156.67, open: 155, previousClose: 154, observedAt: now - 30_000, source: "finnhub" });
  return {
    db: db!,
    registry,
    holder: "test",
    jupiter: {
      getPrices: vi.fn(async (mints: string[], now: number) => {
        const all = new Map([
          [NVDAX, priceResult(NVDAX, 153.43, 2_900_000, now)],
          [NVDAON, priceResult(NVDAON, 157.1, 4_000, now)],
          [GOLD, priceResult(GOLD, 4210, 900_000, now)],
        ]);
        return new Map(mints.filter((m) => all.has(m)).map((m) => [m, all.get(m)!]));
      }),
    },
    finnhub: {
      getHolidays: vi.fn(async () => [{ date: "2026-12-25", tradingHours: null }]),
      getQuote: vi.fn(async (symbol: string) => (symbol === "NVDA" ? nvdaQuote(clock) : null)),
    },
    coingecko: {
      getExchangeRates: vi.fn(async () => ({
        rates: {
          usd: { name: "US Dollar", unit: "$", value: 100_000, type: "fiat" },
          xau: { name: "Gold", unit: "XAU", value: 23.8, type: "commodity" },
          xag: { name: "Silver", unit: "XAG", value: 1_900, type: "commodity" },
        },
      })),
    },
    ...overrides,
  } as RecorderDeps;
}

async function runAll(d: RecorderDeps, now: number, runs: number) {
  const results = [];
  for (let i = 0; i < runs; i++) {
    clock = now + i * 60_000;
    results.push(await runRecorder(d, clock));
  }
  return results;
}

describe("foreignReferenceOf", () => {
  const hk: Asset = { rwaId: "tencent", name: "Tencent", ticker: "700", assetClass: "stock", referenceSymbol: "700.HK", tokens: [] };
  const NOW = 10_000_000;

  it("uses Jupiter's USD stock price only for foreign listings", () => {
    expect(foreignReferenceOf(hk, { price: 44.32, observedAt: NOW - 1_000 }, NOW)).toEqual({
      symbol: "700.HK",
      price: 44.32,
      open: null,
      previousClose: null,
      observedAt: NOW - 1_000,
      source: "jupiter",
    });
    expect(foreignReferenceOf({ ...hk, referenceSymbol: "NVDA" }, { price: 1, observedAt: NOW }, NOW)).toBeNull();
    expect(foreignReferenceOf({ ...hk, referenceSymbol: "BRK.B" }, { price: 1, observedAt: NOW }, NOW)).toBeNull();
    expect(foreignReferenceOf({ ...hk, assetClass: "commodity" }, { price: 1, observedAt: NOW }, NOW)).toBeNull();
  });

  it("ignores missing, non-positive, undated or future-dated stock prices", () => {
    expect(foreignReferenceOf(hk, null, NOW)).toBeNull();
    expect(foreignReferenceOf(hk, { price: 0, observedAt: NOW }, NOW)).toBeNull();
    expect(foreignReferenceOf(hk, { price: 44, observedAt: Number.NaN }, NOW)).toBeNull();
    expect(foreignReferenceOf(hk, { price: 44, observedAt: NOW + 10 * 60_000 }, NOW)).toBeNull();
  });
});

describe("metal reference freshness", () => {
  it("refreshes gold references often enough that a liquid gold snapshot never relies on a stale one", () => {
    const worstAgeAtUse = METALS_REFRESH_MS + LIQUID_SLICES * 60_000;
    expect(worstAgeAtUse).toBeLessThan(DEFAULT_MAX_REFERENCE_AGE_MS);
  });
});

describe.runIf(db)("runRecorder (requires local Postgres: pnpm db:up)", { timeout: 30_000 }, () => {
  const conn = db!;

  beforeEach(() => resetTables(conn));
  afterAll(() => conn.end({ timeout: 5 }));

  it("records every token across one illiquid cycle with session-aware verdicts while the market is open", async () => {
    const d = deps();
    const results = await runAll(d, OPEN, 60);
    expect(results.every((r) => r.status === "ok")).toBe(true);

    const rows = await conn`SELECT mint, session, verdict, drift_reason, gap_pct, reference_source, multiplier, stock_ref_price, reference_open, reference_previous_close FROM snapshots ORDER BY id`;
    const mints = new Set(rows.map((r) => r.mint));
    expect(mints).toEqual(new Set([NVDAX, NVDAON, GOLD]));

    const nvdax = rows.find((r) => r.mint === NVDAX)!;
    expect(nvdax.session).toBe("open");
    expect(nvdax.verdict).toBe("premium");
    expect(nvdax.gap_pct).toBeCloseTo((153.43 / 156.67 - 1) * 100, 9);
    expect(nvdax.reference_source).toBe("finnhub");
    expect(nvdax.multiplier).toBe(1.0028);
    expect(nvdax.stock_ref_price).toBe(156.5);
    expect(nvdax.reference_open).toBe(155);
    expect(nvdax.reference_previous_close).toBe(154);

    const gold = rows.find((r) => r.mint === GOLD)!;
    expect(gold.reference_source).toBe("coingecko_rates");
    expect(gold.gap_pct).toBeCloseTo((4210 / (100_000 / 23.8) - 1) * 100, 9);

    expect(await getState<number>(conn, "run_index")).toBe(60);
    const liquidity = await getState<Record<string, number>>(conn, "liquidity");
    expect(liquidity?.[NVDAX]).toBe(2_900_000);
  });

  it("samples liquid tokens every LIQUID_SLICES runs once their liquidity is known, illiquid ones hourly", async () => {
    await runAll(deps(), OPEN, 120);
    const liquidTimes = (await conn`SELECT observed_at FROM snapshots WHERE mint = ${NVDAX} ORDER BY observed_at`).map((r) => r.observed_at.getTime());
    const gaps = liquidTimes.slice(2).map((t, i) => t - liquidTimes[i + 1]);
    expect(liquidTimes.length).toBeGreaterThanOrEqual(15);
    expect(new Set(gaps)).toEqual(new Set([LIQUID_SLICES * 60_000]));
    const illiquidTimes = (await conn`SELECT observed_at FROM snapshots WHERE mint = ${NVDAON} ORDER BY observed_at`).map((r) => r.observed_at.getTime());
    expect(illiquidTimes).toHaveLength(2);
    expect(illiquidTimes[1] - illiquidTimes[0]).toBe(60 * 60_000);
  });

  it("marks a frozen token price as stale during the session", async () => {
    await runAll(deps(), OPEN, 120);
    const rows = await conn`SELECT drift_reason FROM snapshots WHERE mint = ${NVDAX} ORDER BY id DESC LIMIT 1`;
    expect(rows[0].drift_reason).toBe("stale_token");
  });

  it("records drift, not premium, on a weekend and refreshes references at most hourly", async () => {
    const d = deps();
    await runAll(d, SATURDAY, 60);
    const verdicts = await conn`SELECT DISTINCT verdict FROM snapshots WHERE mint = ${NVDAX}`;
    expect(verdicts.map((v) => v.verdict)).toEqual(["drift"]);
    const [first] = await conn`SELECT drift_reason FROM snapshots WHERE mint = ${NVDAX} ORDER BY id LIMIT 1`;
    expect(first.drift_reason).toBe("market_closed");
    expect(vi.mocked(d.finnhub.getQuote).mock.calls.length).toBeLessThanOrEqual(2);
  });

  it("remembers symbols with no quote and does not retry them every run", async () => {
    const d = deps({
      finnhub: { getHolidays: vi.fn(async () => []), getQuote: vi.fn(async () => null) },
    });
    await runAll(d, OPEN, 120);
    expect(vi.mocked(d.finnhub.getQuote).mock.calls.length).toBe(1);
    expect(Object.keys((await getState<Record<string, number>>(conn, "reference_misses")) ?? {})).toEqual(["NVDA"]);
  });

  it("keeps recording when Finnhub fails, without a verdict for that asset", async () => {
    const d = deps({
      finnhub: {
        getHolidays: vi.fn(async () => []),
        getQuote: vi.fn(async () => {
          throw new Error("429");
        }),
      },
    });
    const results = await runAll(d, OPEN, 60);
    expect(results.every((r) => r.status === "ok")).toBe(true);
    expect(results.some((r) => r.status === "ok" && r.referenceErrors === 1)).toBe(true);
    const nvdax = await conn`SELECT verdict, reference_price FROM snapshots WHERE mint = ${NVDAX}`;
    expect(nvdax.length).toBeGreaterThan(0);
    expect(nvdax.every((r) => r.verdict === null && r.reference_price === null)).toBe(true);
  });

  it("never asks Finnhub for a metal symbol, so a stock ticker can never overwrite gold", async () => {
    const d = deps();
    await runAll(d, OPEN, 60);
    const asked = vi.mocked(d.finnhub.getQuote).mock.calls.map(([symbol]) => symbol);
    expect(asked).not.toContain("XAU");
    const [gold] = await conn`SELECT source FROM reference_quotes WHERE symbol = 'XAU'`;
    expect(gold.source).toBe("coingecko_rates");
  });

  it("refuses to run while another holder has the lease", async () => {
    await acquireLease(conn, LEASE_NAME, "someone-else", 120_000, OPEN);
    await expect(runRecorder(deps(), OPEN + 1_000)).resolves.toEqual({ status: "locked" });
    const [{ count }] = await conn`SELECT count(*)::int AS count FROM snapshots`;
    expect(count).toBe(0);
  });

  it("syncs the registry only when it changes", async () => {
    await runAll(deps(), OPEN, 2);
    const [{ count }] = await conn`SELECT count(*)::int AS count FROM asset_tokens`;
    expect(count).toBe(3);
  });
});
