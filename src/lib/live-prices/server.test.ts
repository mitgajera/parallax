import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { setState } from "@/lib/db/repo";
import { connectTestDb, resetTables } from "@/lib/db/test-db";
import type { Asset, MarketHoliday, ReferenceQuote } from "@/lib/domain/types";
import { runRecorder, type RecorderDeps } from "@/lib/recorder/run";
import type { PriceResult } from "@/lib/sources/jupiter/client";
import { createLivePrices, type LiveContext, loadLiveContext } from "./server";

const db = await connectTestDb("test_live_prices");

const OPEN = Date.parse("2026-12-03T16:00:00Z");
const SATURDAY = Date.parse("2026-12-05T16:00:00Z");
const NVDAX = "Xsc9qvGR1efVDFGLrVsmkzv3qi45LTBjeUKSPmx9qEh";
const NVDAON = "gEGtLTPNQ7jcg25zTetkbmF7teoDLcrfTnQfmn2ondo";
const GOLD = "XsDoVfqeBukxuZHWhdvWHBhgEHjGNst4MLodqsJHzoB";
const HOLIDAYS: MarketHoliday[] = [{ date: "2026-12-25", tradingHours: null }];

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

const PRICES: Record<string, number> = { [NVDAX]: 153.43, [NVDAON]: 157.1, [GOLD]: 4210 };

function priceResult(mint: string, now: number, prices = PRICES): PriceResult {
  return {
    token: {
      mint,
      pricePerShareUsd: prices[mint],
      multiplier: mint === NVDAX ? { current: 1.0017, next: 1.0028, nextEffectiveAt: OPEN + 60_000 } : null,
      decimals: 8,
      liquidityUsd: 2_000_000,
      observedAt: now,
      source: "jupiter",
    },
    stockReference: null,
  };
}

function jupiter(prices = PRICES) {
  return {
    getPrices: vi.fn(async (mints: string[], now: number) => new Map(mints.filter((m) => m in prices).map((m) => [m, priceResult(m, now, prices)]))),
  };
}

const nvdaRef = (at: number) => ({ symbol: "NVDA", price: 156.67, open: 155, previousClose: 154, observedAt: at - 30_000, source: "finnhub" as const, fetchedAt: at - 30_000 });

const unlimited = { take: () => true };

function context(at: number, extra: Partial<LiveContext> = {}): LiveContext {
  const lastSeen = new Map([NVDAX, NVDAON, GOLD].map((mint) => [mint, at - 60_000]));
  return { holidays: HOLIDAYS, priceChanges: {}, references: new Map([["NVDA", nvdaRef(at)]]), lastSeen, ...extra };
}

describe("createLivePrices", () => {
  it("prices verified mints with the recorder's verdict and returns nulls instead of guesses", async () => {
    const live = createLivePrices({ registry, budget: unlimited, jupiter: jupiter(), loadContext: async () => context(OPEN), clock: () => OPEN });
    const { at, prices } = await live.get([NVDAX, NVDAON, GOLD]);
    expect(at).toBe(OPEN);
    expect(prices[NVDAX]).toEqual({ perShare: 153.43, gapPct: (153.43 / 156.67 - 1) * 100, tradable: true, driftReason: null, referencePrice: 156.67 });
    expect(prices[GOLD]).toEqual({ perShare: 4210, gapPct: null, tradable: null, driftReason: null, referencePrice: null });
  });

  it("marks drift while the market is closed and stale tokens during the session", async () => {
    const closed = createLivePrices({ registry, budget: unlimited, jupiter: jupiter(), loadContext: async () => context(SATURDAY), clock: () => SATURDAY });
    expect((await closed.get([NVDAX])).prices[NVDAX]).toMatchObject({ tradable: false, driftReason: "market_closed" });

    const frozen = context(OPEN, { priceChanges: { [NVDAX]: { price: 153.43, changedAt: OPEN - 20 * 60_000 } } });
    const stale = createLivePrices({ registry, budget: unlimited, jupiter: jupiter(), loadContext: async () => frozen, clock: () => OPEN });
    expect((await stale.get([NVDAX])).prices[NVDAX]).toMatchObject({ tradable: false, driftReason: "stale_token" });
  });

  it("returns only the token price when the market calendar is unknown", async () => {
    const live = createLivePrices({ registry, budget: unlimited, jupiter: jupiter(), loadContext: async () => context(OPEN, { holidays: null }), clock: () => OPEN });
    expect((await live.get([NVDAX])).prices[NVDAX]).toEqual({ perShare: 153.43, gapPct: null, tradable: null, driftReason: null, referencePrice: null });
  });

  it("returns all nulls for a mint without a price", async () => {
    const live = createLivePrices({ registry, budget: unlimited, jupiter: jupiter({ [NVDAX]: 153.43 }), loadContext: async () => context(OPEN), clock: () => OPEN });
    expect((await live.get([NVDAON])).prices[NVDAON]).toEqual({ perShare: null, gapPct: null, tradable: null, driftReason: null, referencePrice: null });
  });

  it("coalesces concurrent requests into one upstream call per TTL, keyed per mint", async () => {
    let now = OPEN;
    const source = jupiter();
    const load = vi.fn(async () => context(OPEN));
    const live = createLivePrices({ registry, budget: unlimited, jupiter: source, loadContext: load, clock: () => now, ttlMs: 3_000 });
    await Promise.all([live.get([NVDAX, GOLD]), live.get([NVDAX]), live.get([GOLD, NVDAX])]);
    expect(source.getPrices).toHaveBeenCalledTimes(1);
    expect(source.getPrices.mock.calls[0][0]).toEqual([NVDAX, GOLD]);
    expect(load).toHaveBeenCalledTimes(1);

    now += 1_000;
    await live.get([NVDAX, NVDAON]);
    expect(source.getPrices).toHaveBeenCalledTimes(2);
    expect(source.getPrices.mock.calls[1][0]).toEqual([NVDAON]);

    now += 3_000;
    await live.get([NVDAX]);
    expect(source.getPrices).toHaveBeenCalledTimes(3);
    expect(load).toHaveBeenCalledTimes(2);
  });

  it("does not cache an upstream failure", async () => {
    const source = jupiter();
    source.getPrices.mockRejectedValueOnce(new Error("down"));
    const live = createLivePrices({ registry, budget: unlimited, jupiter: source, loadContext: async () => context(OPEN), clock: () => OPEN });
    await expect(live.get([NVDAX])).rejects.toThrow("down");
    expect((await live.get([NVDAX])).prices[NVDAX].perShare).toBe(153.43);
  });

  it("does not confirm a premium as tradable when the recorder has not seen the token recently", async () => {
    const moved = context(OPEN, { priceChanges: { [NVDAX]: { price: 150, changedAt: OPEN - 55 * 60_000 } }, lastSeen: new Map([[NVDAX, OPEN - 55 * 60_000]]) });
    const live = createLivePrices({ registry, budget: unlimited, jupiter: jupiter(), loadContext: async () => moved, clock: () => OPEN });
    const price = (await live.get([NVDAX])).prices[NVDAX];
    expect(price.tradable).toBeNull();
    expect(price.perShare).toBe(153.43);

    const unseen = createLivePrices({ registry, budget: unlimited, jupiter: jupiter(), loadContext: async () => context(OPEN, { lastSeen: new Map() }), clock: () => OPEN });
    expect((await unseen.get([NVDAX])).prices[NVDAX].tradable).toBeNull();

    const closed = createLivePrices({ registry, budget: unlimited, jupiter: jupiter(), loadContext: async () => context(SATURDAY, { lastSeen: new Map() }), clock: () => SATURDAY });
    expect((await closed.get([NVDAX])).prices[NVDAX]).toMatchObject({ tradable: false, driftReason: "market_closed" });
  });

  it("stops calling upstream once the global budget is spent and does not cache the miss", async () => {
    let tokens = 1;
    const source = jupiter();
    const live = createLivePrices({ registry, budget: { take: () => tokens-- > 0 }, jupiter: source, loadContext: async () => context(OPEN), clock: () => OPEN });
    expect((await live.get([NVDAX])).prices[NVDAX].perShare).toBe(153.43);
    const partial = await live.get([NVDAX, GOLD]);
    expect(partial.prices[NVDAX].perShare).toBe(153.43);
    expect(partial.prices[GOLD]).toEqual({ perShare: null, gapPct: null, tradable: null, driftReason: null, referencePrice: null });
    expect(source.getPrices).toHaveBeenCalledTimes(1);
    tokens = 1;
    expect((await live.get([GOLD])).prices[GOLD].perShare).toBe(4210);
  });

  it("spends one budget unit per upstream batch", async () => {
    const take = vi.fn(() => true);
    const many: Asset[] = [{ ...registry[0], tokens: Array.from({ length: 60 }, (_, i) => ({ ...registry[0].tokens[0], mint: `M${i}`.padEnd(32, "x") })) }];
    const prices = Object.fromEntries(many[0].tokens.map((token) => [token.mint, 10]));
    const source = jupiter(prices);
    const live = createLivePrices({ registry: many, budget: { take }, jupiter: source, loadContext: async () => context(OPEN), clock: () => OPEN });
    await live.get(many[0].tokens.map((token) => token.mint));
    expect(take).toHaveBeenCalledTimes(2);
    expect(source.getPrices.mock.calls.map((call) => call[0].length)).toEqual([50, 10]);
  });

  it("only knows registry mints", () => {
    const live = createLivePrices({ registry, budget: unlimited, jupiter: jupiter(), loadContext: async () => context(OPEN) });
    expect(live.isKnown(NVDAX)).toBe(true);
    expect(live.isKnown("So11111111111111111111111111111111111111112")).toBe(false);
  });
});

describe.runIf(db)("live prices against the recorder (requires local Postgres)", { timeout: 30_000 }, () => {
  const conn = db!;
  beforeEach(async () => {
    await resetTables(conn);
    await setState(conn, "liquidity", { [NVDAX]: 2_000_000, [NVDAON]: 2_000_000, [GOLD]: 2_000_000 });
  });
  afterAll(() => conn.end({ timeout: 5 }));

  function recorderDeps(source: ReturnType<typeof jupiter>, clock: { now: number }): RecorderDeps {
    const quote = (): ReferenceQuote => ({ symbol: "NVDA", price: 156.67, open: 155, previousClose: 154, observedAt: clock.now - 30_000, source: "finnhub" });
    return {
      db: conn,
      registry,
      holder: "test",
      jupiter: source,
      finnhub: { getHolidays: vi.fn(async () => HOLIDAYS), getQuote: vi.fn(async (symbol: string) => (symbol === "NVDA" ? quote() : null)) },
      coingecko: {
        getExchangeRates: vi.fn(async () => ({
          rates: {
            usd: { name: "US Dollar", unit: "$", value: 100_000, type: "fiat" },
            xau: { name: "Gold", unit: "XAU", value: 23.8, type: "commodity" },
            xag: { name: "Silver", unit: "XAG", value: 1_900, type: "commodity" },
          },
        })),
      },
    } as RecorderDeps;
  }

  async function compareAt(start: number, steps: number[], pricesAt: (step: number) => Record<string, number>) {
    const clock = { now: start };
    for (const [index, offset] of steps.entries()) {
      clock.now = start + offset;
      const prices = pricesAt(index);
      const live = createLivePrices({ registry, budget: unlimited, jupiter: jupiter(prices), loadContext: (symbols, now) => loadLiveContext(conn, symbols, now), clock: () => clock.now, ttlMs: 0 });
      const expected = await live.get([NVDAX, NVDAON, GOLD]);
      const result = await runRecorder(recorderDeps(jupiter(prices), clock), clock.now);
      expect(result.status).toBe("ok");
      if (index === 0) continue;
      const rows = await conn<{ mint: string; token_price_usd: number; gap_pct: number | null; verdict: string | null; drift_reason: string | null; reference_price: number | null }[]>`
        SELECT mint, token_price_usd, gap_pct, verdict, drift_reason, reference_price FROM snapshots WHERE observed_at = ${new Date(clock.now)}`;
      expect(rows.map((row) => row.mint).sort()).toEqual([NVDAX, NVDAON, GOLD].sort());
      for (const row of rows) {
        expect(expected.prices[row.mint]).toEqual({
          perShare: row.token_price_usd,
          gapPct: row.gap_pct,
          tradable: row.verdict === null ? null : row.verdict === "premium",
          driftReason: row.drift_reason,
          referencePrice: row.gap_pct === null ? null : row.reference_price,
        });
      }
    }
  }

  it("matches what the recorder stores at the same instant, across a pending multiplier switch and a frozen price", async () => {
    await compareAt(OPEN, [0, 60_000, 120_000, 20 * 60_000], (step) => (step === 2 ? { ...PRICES, [NVDAX]: 154 } : step === 3 ? { ...PRICES, [NVDAX]: 154 } : PRICES));
    const kinds = await conn`SELECT DISTINCT drift_reason FROM snapshots WHERE mint = ${NVDAX}`;
    expect(kinds.map((k) => k.drift_reason)).toEqual(expect.arrayContaining([null, "stale_token"]));
    const multipliers = await conn`SELECT DISTINCT multiplier FROM snapshots WHERE mint = ${NVDAX}`;
    expect(multipliers.map((m) => m.multiplier).sort()).toEqual([1.0017, 1.0028]);
  });

  it("matches the recorder while the market is closed", async () => {
    await compareAt(SATURDAY, [0, 60_000], () => PRICES);
    const [row] = await conn`SELECT drift_reason FROM snapshots WHERE mint = ${NVDAX} ORDER BY id DESC LIMIT 1`;
    expect(row.drift_reason).toBe("market_closed");
  });
});
