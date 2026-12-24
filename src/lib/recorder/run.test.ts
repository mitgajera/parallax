import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { acquireLease, getState, setState } from "@/lib/db/repo";
import { connectTestDb, resetTables } from "@/lib/db/test-db";
import type { Asset, ReferenceQuote } from "@/lib/domain/types";
import { HttpError } from "@/lib/sources/http";
import type { PriceResult } from "@/lib/sources/jupiter/client";
import { DEFAULT_MAX_REFERENCE_AGE_MS } from "@/lib/pricing/gap";
import { LIQUID_SLICES, OFF_HOURS_ILLIQUID_SLICES } from "./plan";
import { FINNHUB_CALLS_KEY, FINNHUB_QUOTES_PER_MINUTE, foreignReferenceOf, LEASE_NAME, METALS_REFRESH_MS, runRecorder, type RecorderDeps } from "./run";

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

  it("keeps thin tokens hourly in pre-market, where runs come every few minutes", async () => {
    const preMarket = Date.parse("2026-12-03T12:00:00Z");
    for (let i = 0; i < OFF_HOURS_ILLIQUID_SLICES * 2; i++) {
      clock = preMarket + i * 5 * 60_000;
      await runRecorder(deps(), clock);
    }
    const illiquidTimes = (await conn`SELECT observed_at FROM snapshots WHERE mint = ${NVDAON} ORDER BY observed_at`).map((r) => r.observed_at.getTime());
    expect(illiquidTimes).toHaveLength(2);
    expect(illiquidTimes[1] - illiquidTimes[0]).toBe(OFF_HOURS_ILLIQUID_SLICES * 5 * 60_000);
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

  it("never makes more than the Finnhub per-minute allowance, counting calls from earlier runs", async () => {
    const wall = 1_000_000;
    const full = Array.from({ length: FINNHUB_QUOTES_PER_MINUTE }, (_, i) => wall - 10_000 + i);
    await setState(conn, FINNHUB_CALLS_KEY, full);
    await setState(conn, "liquidity", { [NVDAX]: 2_900_000 });
    const blocked = deps({ clock: () => wall });
    clock = OPEN;
    await runRecorder(blocked, OPEN);
    expect(blocked.finnhub.getQuote).not.toHaveBeenCalled();
    expect(await getState<number[]>(conn, FINNHUB_CALLS_KEY)).toEqual(full);

    await setState(conn, FINNHUB_CALLS_KEY, [...full.slice(1), wall - 60_000]);
    const oneLeft = deps({ clock: () => wall });
    await runRecorder(oneLeft, OPEN);
    expect(oneLeft.finnhub.getQuote).toHaveBeenCalledTimes(1);
    const stored = (await getState<number[]>(conn, FINNHUB_CALLS_KEY))!;
    expect(stored).toHaveLength(FINNHUB_QUOTES_PER_MINUTE);
    expect(stored).not.toContain(wall - 60_000);
    expect(stored.at(-1)).toBe(wall);
  });

  it("remembers symbols with no quote and does not retry them every run", async () => {
    const d = deps({
      finnhub: { getHolidays: vi.fn(async () => []), getQuote: vi.fn(async () => null) },
    });
    await runAll(d, OPEN, 120);
    expect(vi.mocked(d.finnhub.getQuote).mock.calls.length).toBe(1);
    expect(Object.keys((await getState<Record<string, number>>(conn, "reference_misses")) ?? {})).toEqual(["NVDA"]);
  });

  it("keeps fetching after one failed quote but stops at a rate-limit response", async () => {
    const AAPLX = "XsbEhLAtcf6HdfpFZ5xEMdqW8nfAvcsP5bdudRLJzJp";
    const apple: Asset = { rwaId: "apple", name: "Apple", ticker: "AAPL", assetClass: "stock", referenceSymbol: "AAPL", tokens: [{ coinId: "apple-xstock", symbol: "AAPLX", issuerId: "xstocks-ecosystem", issuerName: "xStocks", mint: AAPLX }] };
    await setState(conn, "liquidity", { [NVDAX]: 2_900_000, [AAPLX]: 2_900_000 });
    const jupiter = { getPrices: vi.fn(async (mints: string[], now: number) => new Map(mints.filter((m) => m === NVDAX || m === AAPLX).map((m) => [m, priceResult(m, 150, 2_900_000, now)]))) };
    const quote = (symbol: string): ReferenceQuote => ({ symbol, price: 151, open: null, previousClose: null, observedAt: OPEN - 10_000, source: "finnhub" });

    const flaky = vi.fn(async (symbol: string) => {
      if (flaky.mock.calls.length === 1) throw new Error("network");
      return quote(symbol);
    });
    clock = OPEN;
    const first = await runRecorder(deps({ registry: [...registry, apple], jupiter, finnhub: { getHolidays: vi.fn(async () => []), getQuote: flaky } }), OPEN);
    expect(flaky).toHaveBeenCalledTimes(2);
    expect(first).toMatchObject({ status: "ok", referenceErrors: 1, referencesFetched: 1 });

    await resetTables(conn);
    await setState(conn, "liquidity", { [NVDAX]: 2_900_000, [AAPLX]: 2_900_000 });
    const limited = vi.fn(async () => {
      throw new HttpError(429, "finnhub.io/api/v1/quote", "Request returned 429");
    });
    await runRecorder(deps({ registry: [...registry, apple], jupiter, finnhub: { getHolidays: vi.fn(async () => []), getQuote: limited } }), OPEN);
    expect(limited).toHaveBeenCalledTimes(1);
    expect(await getState<number[]>(conn, FINNHUB_CALLS_KEY)).toHaveLength(1);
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

  const ONE_SHARE = { current: 1, next: 1, nextEffectiveAt: 0 };
  const allLiquid = () => setState(conn, "liquidity", { [NVDAX]: 2_000_000, [NVDAON]: 2_000_000, [GOLD]: 2_000_000 });
  const onlyJupiter = (priced: Record<string, PriceResult["token"]["multiplier"]>) =>
    vi.fn(async (mints: string[], now: number) => {
      const prices = { [NVDAX]: 153.43, [NVDAON]: 157.1 } as Record<string, number>;
      return new Map(
        mints
          .filter((m) => m in priced)
          .map((m) => {
            const result = priceResult(m, prices[m], 4_000, now);
            return [m, { ...result, token: { ...result.token, multiplier: priced[m] } }] as const;
          }),
      );
    });

  it("fills a Jupiter-unpriced mint from Coingecko onchain with the same gap math, never as tradable", async () => {
    clock = OPEN;
    await allLiquid();
    const baseline = await runRecorder(deps({ jupiter: { getPrices: onlyJupiter({ [NVDAX]: null, [NVDAON]: ONE_SHARE }) } }), OPEN);
    expect(baseline).toMatchObject({ status: "ok", coingeckoPriced: 0 });
    const [viaJupiter] = await conn`SELECT token_price_usd, gap_pct, verdict, multiplier, liquidity_usd, reference_price FROM snapshots WHERE mint = ${NVDAON}`;
    expect(viaJupiter.verdict).toBe("premium");

    await resetTables(conn);
    await allLiquid();
    const getOnchainTokenPrices = vi.fn(async (mints: string[]) =>
      new Map(mints.filter((m) => m === NVDAON).map((m) => [m, { priceUsd: 157.1, reserveUsd: 4_000 }])),
    );
    const mintScales = vi.fn(async (mints: string[]) => new Map(mints.map((m) => [m, { decimals: 8, multiplier: ONE_SHARE }])));
    const d = deps({ jupiter: { getPrices: onlyJupiter({ [NVDAX]: null }) }, mintScales });
    d.coingecko = { ...d.coingecko, getOnchainTokenPrices };
    const result = await runRecorder(d, OPEN);
    expect(result).toMatchObject({ status: "ok", coingeckoPriced: 1 });
    expect(getOnchainTokenPrices).toHaveBeenCalledTimes(1);
    expect(getOnchainTokenPrices.mock.calls[0][0].sort()).toEqual([GOLD, NVDAON].sort());
    expect(mintScales).toHaveBeenCalledWith([NVDAON]);

    const [nvdax] = await conn`SELECT token_price_usd FROM snapshots WHERE mint = ${NVDAX}`;
    expect(nvdax.token_price_usd).toBe(153.43);
    const [viaCoinGecko] = await conn`SELECT token_price_usd, gap_pct, verdict, drift_reason, multiplier, liquidity_usd, reference_price FROM snapshots WHERE mint = ${NVDAON}`;
    expect(viaCoinGecko.gap_pct).toBeCloseTo((157.1 / 156.67 - 1) * 100, 9);
    const jupiterMath = { ...viaJupiter };
    delete jupiterMath.verdict;
    const { verdict, drift_reason, ...coingeckoMath } = viaCoinGecko;
    expect(coingeckoMath).toEqual(jupiterMath);
    expect({ verdict, drift_reason }).toEqual({ verdict: "drift", drift_reason: "stale_token" });
    expect((await getState<Record<string, number>>(conn, "liquidity"))?.[NVDAON]).toBe(0);
    expect((await conn`SELECT count(*)::int AS count FROM snapshots WHERE mint = ${GOLD}`)[0].count).toBe(0);
  });

  it("leaves a mint unpriced when the Coingecko fallback fails", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    clock = OPEN;
    await allLiquid();
    const mintScales = vi.fn(async () => new Map());
    const d = deps({ jupiter: { getPrices: onlyJupiter({ [NVDAX]: null }) }, mintScales });
    d.coingecko = {
      ...d.coingecko,
      getOnchainTokenPrices: vi.fn(async () => {
        throw new Error("503");
      }),
    };
    const result = await runRecorder(d, OPEN);
    expect(result).toMatchObject({ status: "ok", coingeckoPriced: 0 });
    expect(mintScales).not.toHaveBeenCalled();
    expect((await conn`SELECT mint FROM snapshots`).map((r) => r.mint)).toEqual([NVDAX]);
    expect(log).toHaveBeenCalledWith("coingecko onchain fallback failed:", { name: "Error" });
    log.mockRestore();
  });

  it("syncs the registry only when it changes", async () => {
    await runAll(deps(), OPEN, 2);
    const [{ count }] = await conn`SELECT count(*)::int AS count FROM asset_tokens`;
    expect(count).toBe(3);
  });
});
