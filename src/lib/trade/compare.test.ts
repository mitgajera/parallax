import { describe, expect, it, vi } from "vitest";
import type { Asset, ExecutionQuote } from "@/lib/domain/types";
import { NoRouteError, USDC_MINT, type ExecutionQuoteRequest, type PriceResult } from "@/lib/sources/jupiter/client";
import { QueueFullError } from "@/lib/sources/rate-limit";
import { betterIssuerFor, costVsBestBps, executionPricePerShare, gapVsReference, type IssuerQuoteInput, rankIssuers } from "./compare";
import { type CompareDeps, createCompareCache, handleCompare } from "./compare-server";
import { createIpRateLimiter } from "./rate-limit";

const issuer = (mint: string, issuerName: string, result: IssuerQuoteInput["result"], liquidityUsd: number | null = null): IssuerQuoteInput => ({
  mint,
  symbol: mint.toUpperCase(),
  issuerName,
  liquidityUsd,
  result,
});
const priced = (pricePerShareUsd: number) => ({ ok: true as const, pricePerShareUsd, feeBps: 5, router: "metis" });

describe("executionPricePerShare", () => {
  it("prices a buy from USDC in and scaled shares out", () => {
    // 100 USDC for 0.66 raw-UI shares * 1.0028 multiplier
    const price = executionPricePerShare({ side: "buy", inAmountRaw: "100000000", outAmountRaw: "66000000", tokenDecimals: 8, tokenMultiplier: 1.0028, usdcUsd: 1 });
    expect(price).toBeCloseTo(100 / (0.66 * 1.0028), 9);
  });

  it("prices a sell from shares in and USDC out, normalized for USDC deviation", () => {
    const price = executionPricePerShare({ side: "sell", inAmountRaw: "50000000", outAmountRaw: "74500000", tokenDecimals: 8, tokenMultiplier: 1, usdcUsd: 0.999 });
    expect(price).toBeCloseTo((74.5 * 0.999) / 0.5, 9);
  });

  it("returns null for zero amounts or a missing USDC price", () => {
    expect(executionPricePerShare({ side: "buy", inAmountRaw: "100000000", outAmountRaw: "0", tokenDecimals: 8, tokenMultiplier: 1, usdcUsd: 1 })).toBeNull();
    expect(executionPricePerShare({ side: "sell", inAmountRaw: "1", outAmountRaw: "0", tokenDecimals: 8, tokenMultiplier: 1, usdcUsd: 1 })).toBeNull();
    expect(executionPricePerShare({ side: "buy", inAmountRaw: "100", outAmountRaw: "100", tokenDecimals: 8, tokenMultiplier: 1, usdcUsd: 0 })).toBeNull();
  });
});

describe("cost and gap", () => {
  it("measures cost against the best price on each side and never goes negative", () => {
    expect(costVsBestBps("buy", 101, 100)).toBeCloseTo(100, 9);
    expect(costVsBestBps("sell", 99, 100)).toBeCloseTo(100, 9);
    expect(costVsBestBps("buy", 100, 100)).toBe(0);
    expect(costVsBestBps("buy", 99, 100)).toBe(0);
  });

  it("computes the gap against the real share and handles a missing reference", () => {
    expect(gapVsReference(151.5, 150)).toBeCloseTo(1, 9);
    expect(gapVsReference(148.5, 150)).toBeCloseTo(-1, 9);
    expect(gapVsReference(150, null)).toBeNull();
    expect(gapVsReference(150, 0)).toBeNull();
  });
});

describe("rankIssuers", () => {
  const inputs = [
    issuer("a", "Ondo Finance", priced(151), 1_000),
    issuer("b", "xStocks", priced(150), 5_000),
    issuer("c", "Securitize", { ok: false, reason: "No route at this size" }, 9_000),
    issuer("d", "Backpack Securities", priced(152)),
  ];

  it("ranks buys cheapest first with cost vs best in bps and failures last", () => {
    const rows = rankIssuers("buy", inputs, 150);
    expect(rows.map((row) => row.mint)).toEqual(["b", "a", "d", "c"]);
    const [best, second, , failed] = rows;
    expect(best).toMatchObject({ status: "ok", best: true, costVsBestBps: 0, gapPct: 0 });
    expect(second.status === "ok" && second.costVsBestBps).toBeCloseTo((151 / 150 - 1) * 10_000, 9);
    expect(failed).toEqual({ status: "error", mint: "c", symbol: "C", issuerName: "Securitize", liquidityUsd: 9_000, reason: "No route at this size" });
  });

  it("ranks sells highest price first", () => {
    const rows = rankIssuers("sell", inputs, null);
    expect(rows.map((row) => row.mint)).toEqual(["d", "a", "b", "c"]);
    expect(rows[2].status === "ok" && rows[2].costVsBestBps).toBeCloseTo((1 - 150 / 152) * 10_000, 9);
    expect(rows[0].status === "ok" && rows[0].gapPct).toBeNull();
  });

  it("breaks price ties by liquidity and handles all failures", () => {
    const tie = rankIssuers("buy", [issuer("x", "X", priced(100), 10), issuer("y", "Y", priced(100), 20)], null);
    expect(tie.map((row) => row.mint)).toEqual(["y", "x"]);
    expect(tie.every((row) => row.status === "ok" && row.costVsBestBps === 0)).toBe(true);
    const none = rankIssuers("buy", [issuer("x", "X", { ok: false, reason: "busy" })], null);
    expect(none).toEqual([expect.objectContaining({ status: "error", reason: "busy" })]);
    expect(rankIssuers("buy", [], 100)).toEqual([]);
  });

  it("treats non-finite or non-positive prices as failures", () => {
    const rows = rankIssuers("buy", [issuer("x", "X", priced(Number.NaN)), issuer("y", "Y", priced(0)), issuer("z", "Z", priced(10))], null);
    expect(rows.map((row) => [row.mint, row.status])).toEqual([
      ["z", "ok"],
      ["x", "error"],
      ["y", "error"],
    ]);
  });
});

describe("betterIssuerFor", () => {
  const rows = rankIssuers("buy", [issuer("a", "Ondo Finance", priced(150)), issuer("b", "xStocks", priced(150.3)), issuer("c", "Securitize", { ok: false, reason: "No route" })], null);

  it("names the cheaper issuer and the saving in bps", () => {
    expect(betterIssuerFor(rows, "b")).toEqual({ mint: "a", issuerName: "Ondo Finance", symbol: "A", savingsBps: expect.closeTo(20, 6) });
  });

  it("returns nothing when the current mint is best, unknown or within the hint threshold", () => {
    expect(betterIssuerFor(rows, "a")).toBeNull();
    expect(betterIssuerFor(rows, "zzz")).toBeNull();
    const near = rankIssuers("buy", [issuer("a", "A", priced(100)), issuer("b", "B", priced(100.029))], null);
    expect(betterIssuerFor(near, "b")).toBeNull();
  });

  it("points a mint without a route at the best priced one", () => {
    expect(betterIssuerFor(rows, "c")).toMatchObject({ mint: "a", savingsBps: null });
  });
});

const ONDO = "gEGtLTPNQ7jcg25zTetkbmF7teoDLcrfTnQfmn2ondo";
const XSTOCK = "Xsc9qvGR1efVDFGLrVsmkzv3qi45LTBjeUKSPmx9qEh";
const SECURITIZE = "6yqHep7MGiy3tTkQv54BkjiATGdVszWZCp36j1VPCsF3";
const NOW = Date.parse("2026-12-03T16:00:00Z");

const registry: Asset[] = [
  {
    rwaId: "nvidia",
    name: "Nvidia",
    ticker: "NVDA",
    assetClass: "stock",
    referenceSymbol: "NVDA",
    tokens: [
      { coinId: "o", symbol: "NVDAON", issuerId: null, issuerName: "Ondo Finance", mint: ONDO },
      { coinId: "x", symbol: "NVDAX", issuerId: null, issuerName: "xStocks", mint: XSTOCK },
      { coinId: "s", symbol: "NVDA", issuerId: null, issuerName: "Securitize", mint: SECURITIZE },
    ],
  },
];

function priceFor(mint: string, pricePerShareUsd: number, decimals: number, multiplier: number | null, liquidityUsd: number | null): PriceResult {
  return {
    token: {
      mint,
      pricePerShareUsd,
      multiplier: multiplier === null ? null : { current: multiplier, next: null, nextEffectiveAt: null },
      decimals,
      liquidityUsd,
      observedAt: NOW,
      source: "jupiter",
    },
    stockReference: null,
  };
}

function quoteFor(request: ExecutionQuoteRequest, outAmountRaw: string): ExecutionQuote {
  return {
    inputMint: request.inputMint,
    outputMint: request.outputMint,
    inAmountRaw: String(request.amountRaw),
    outAmountRaw,
    inUsd: 0,
    outUsd: 0,
    effectivePricePerShareUsd: 1,
    feeBps: 2,
    router: "metis",
    observedAt: NOW,
  };
}

function makeDeps(rest: Partial<CompareDeps> = {}) {
  const prices = new Map([
    [ONDO, priceFor(ONDO, 150, 9, null, 400_000)],
    [XSTOCK, priceFor(XSTOCK, 150, 8, 1.0028, 2_000_000)],
    [SECURITIZE, priceFor(SECURITIZE, 150, 6, null, null)],
    [USDC_MINT, priceFor(USDC_MINT, 1, 6, null, null)],
  ]);
  const getExecutionQuote = vi.fn(async (request: ExecutionQuoteRequest) => {
    // $100 buys: Ondo 0.664 shares (~$150.60), xStocks 0.664 raw * 1.0028 (~$150.18), Securitize has no route
    if (request.outputMint === ONDO) return quoteFor(request, "664000000");
    if (request.outputMint === XSTOCK) return quoteFor(request, "66400000");
    throw new NoRouteError("none");
  });
  const deps: CompareDeps = {
    jupiter: { getPrices: vi.fn(async () => prices), getExecutionQuote },
    registry,
    getReference: vi.fn(async () => ({ price: 150, observedAt: NOW - 60_000 })),
    mintDecimals: vi.fn(async (mint: string) => prices.get(mint)!.token.decimals),
    sessionOpen: vi.fn(async () => true),
    now: () => NOW,
    limiter: createIpRateLimiter({ capacity: 100, refillPerMinute: 100 }),
    cache: createCompareCache(),
    ...rest,
  };
  return { deps, getExecutionQuote };
}

const compare = (query: string, ip = "1.1.1.1") => new Request(`http://localhost/api/trade/compare?${query}`, { headers: { "x-forwarded-for": ip } });

describe("handleCompare", () => {
  it("quotes every verified mint sequentially and ranks them by price per underlying share", async () => {
    const { deps, getExecutionQuote } = makeDeps();
    const response = await handleCompare(compare("rwaId=nvidia&side=buy&size=100"), deps);
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body).toMatchObject({ rwaId: "nvidia", side: "buy", sizeUsd: 100, referencePrice: 150, tradable: true, driftReason: null });
    expect(body.rows.map((row: { mint: string }) => row.mint)).toEqual([XSTOCK, ONDO, SECURITIZE]);
    expect(body.rows[0].pricePerShareUsd).toBeCloseTo(100 / (0.664 * 1.0028), 9);
    expect(body.rows[0].liquidityUsd).toBe(2_000_000);
    expect(body.rows[1].costVsBestBps).toBeCloseTo((100 / 0.664 / (100 / (0.664 * 1.0028)) - 1) * 10_000, 6);
    expect(body.rows[2]).toMatchObject({ status: "error", reason: "No route at this size" });
    expect(getExecutionQuote).toHaveBeenCalledTimes(3);
    expect(getExecutionQuote).toHaveBeenCalledWith(expect.objectContaining({ inputMint: USDC_MINT, outputMint: XSTOCK, amountRaw: 100_000_000n }));
  });

  it("sizes sells in raw token units using the active multiplier", async () => {
    const { deps, getExecutionQuote } = makeDeps();
    getExecutionQuote.mockImplementation(async (request: ExecutionQuoteRequest) => quoteFor(request, "99000000"));
    await handleCompare(compare("rwaId=nvidia&side=sell&size=100"), deps);
    expect(getExecutionQuote).toHaveBeenCalledWith(expect.objectContaining({ inputMint: XSTOCK, outputMint: USDC_MINT, amountRaw: 66_480_521n }));
  });

  it("labels the gap as drift when the market is closed", async () => {
    const { deps } = makeDeps({ sessionOpen: vi.fn(async () => false) });
    const body = await (await handleCompare(compare("rwaId=nvidia&side=buy&size=100"), deps)).json();
    expect(body).toMatchObject({ tradable: false, driftReason: "market_closed" });
  });

  it("labels a stale reference as drift and reports no reference as not tradable", async () => {
    const stale = makeDeps({ getReference: vi.fn(async () => ({ price: 150, observedAt: NOW - 60 * 60_000 })) });
    expect(await (await handleCompare(compare("rwaId=nvidia&side=buy&size=100"), stale.deps)).json()).toMatchObject({ tradable: false, driftReason: "stale_reference" });
    const none = makeDeps({ getReference: vi.fn(async () => null) });
    const body = await (await handleCompare(compare("rwaId=nvidia&side=buy&size=100"), none.deps)).json();
    expect(body).toMatchObject({ tradable: false, referencePrice: null });
    expect(body.rows[0].gapPct).toBeNull();
  });

  it("validates the query and only accepts registry assets, before any upstream call", async () => {
    const { deps, getExecutionQuote } = makeDeps();
    for (const query of ["rwaId=nvidia&side=hold&size=100", "rwaId=nvidia&side=buy&size=5", "rwaId=nvidia&side=buy&size=1e3", "rwaId=../x&side=buy&size=100", "side=buy&size=100", "rwaId=nvidia&side=buy&size=100&x=1"]) {
      expect((await handleCompare(compare(query), deps)).status).toBe(400);
    }
    expect((await handleCompare(compare("rwaId=not-listed&side=buy&size=100"), deps)).status).toBe(404);
    expect(getExecutionQuote).not.toHaveBeenCalled();
  });

  it("caches a complete result for 30 seconds", async () => {
    let now = NOW;
    const { deps, getExecutionQuote } = makeDeps({ now: () => now });
    await handleCompare(compare("rwaId=nvidia&side=buy&size=100"), deps);
    await handleCompare(compare("rwaId=nvidia&side=buy&size=100"), deps);
    expect(getExecutionQuote).toHaveBeenCalledTimes(3);
    now += 30_000;
    await handleCompare(compare("rwaId=nvidia&side=buy&size=100"), deps);
    expect(getExecutionQuote).toHaveBeenCalledTimes(6);
  });

  it("reports a busy issuer without caching it, and keeps the others", async () => {
    const { deps, getExecutionQuote } = makeDeps();
    getExecutionQuote.mockImplementationOnce(async () => {
      throw new QueueFullError();
    });
    const body = await (await handleCompare(compare("rwaId=nvidia&side=buy&size=100"), deps)).json();
    expect(body.rows.find((row: { mint: string }) => row.mint === ONDO)).toMatchObject({ status: "error", reason: "Quote service busy" });
    expect(body.rows[0]).toMatchObject({ status: "ok", mint: XSTOCK });
    await handleCompare(compare("rwaId=nvidia&side=buy&size=100"), deps);
    expect(getExecutionQuote).toHaveBeenCalledTimes(6);
  });

  it("refuses an xStocks token without a multiplier and a mint whose decimals do not match the chain", async () => {
    const { deps } = makeDeps({ mintDecimals: vi.fn(async (mint: string) => (mint === ONDO ? 6 : 8)) });
    const prices = await deps.jupiter.getPrices([], NOW);
    prices.set(XSTOCK, priceFor(XSTOCK, 150, 8, null, null));
    const body = await (await handleCompare(compare("rwaId=nvidia&side=buy&size=100"), deps)).json();
    expect(body.rows.find((row: { mint: string }) => row.mint === XSTOCK)).toMatchObject({ reason: "Share multiplier unavailable" });
    expect(body.rows.find((row: { mint: string }) => row.mint === ONDO)).toMatchObject({ reason: "Token data did not match the chain" });
  });

  it("maps a failed price lookup to 502 and a full queue to 429", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const down = makeDeps({ jupiter: { getPrices: vi.fn(async () => Promise.reject(new Error("down"))), getExecutionQuote: vi.fn() } });
    expect((await handleCompare(compare("rwaId=nvidia&side=buy&size=100"), down.deps)).status).toBe(502);
    const busy = makeDeps({ jupiter: { getPrices: vi.fn(async () => Promise.reject(new QueueFullError())), getExecutionQuote: vi.fn() } });
    expect((await handleCompare(compare("rwaId=nvidia&side=buy&size=100"), busy.deps)).status).toBe(429);
    spy.mockRestore();
  });

  it("rate limits per client IP", async () => {
    const { deps } = makeDeps({ limiter: createIpRateLimiter({ capacity: 1, refillPerMinute: 1, now: () => 0 }) });
    expect((await handleCompare(compare("rwaId=nvidia&side=buy&size=100"), deps)).status).toBe(200);
    expect((await handleCompare(compare("rwaId=nvidia&side=buy&size=100"), deps)).status).toBe(429);
    expect((await handleCompare(compare("rwaId=nvidia&side=buy&size=100", "2.2.2.2"), deps)).status).toBe(200);
  });
});
