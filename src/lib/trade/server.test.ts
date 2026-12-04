import { Keypair, PublicKey, SystemProgram, TransactionMessage, VersionedTransaction } from "@solana/web3.js";
import { describe, expect, it, vi } from "vitest";
import type { Asset, ExecutionQuote } from "@/lib/domain/types";
import { HttpError } from "@/lib/sources/http";
import { NoRouteError, OrderUnavailableError, USDC_MINT, type PriceResult } from "@/lib/sources/jupiter/client";
import { createJupiterClient } from "@/lib/sources/jupiter/client";
import { createRateLimiter, QueueFullError } from "@/lib/sources/rate-limit";
import { MintAccountError } from "@/lib/sources/solana/mint";
import orders from "./__fixtures__/jupiter-orders.json";
import { createIpRateLimiter } from "./rate-limit";
import { createPriceCache, handleExecute, handleQuote, PRICE_CACHE_TTL_MS, QUOTE_TTL_MS, type TradeDeps } from "./server";
import { jsonRequest, testTransaction } from "./test-utils";

const NVDAX = "Xsc9qvGR1efVDFGLrVsmkzv3qi45LTBjeUKSPmx9qEh";
const LOOKALIKE = "Fake1111111111111111111111111111111111111111";
const REAL_ORDER = orders.find((order) => order.label === "buy-NVDAX-50")!;
const WALLET = REAL_ORDER.taker;
const ORDER_TX = REAL_ORDER.transaction;
const NOW = Date.parse("2026-12-03T16:00:00Z");
const MULTIPLIER = 1.0028;

const registry: Asset[] = [
  {
    rwaId: "nvidia",
    name: "Nvidia",
    ticker: "NVDA",
    assetClass: "stock",
    referenceSymbol: "NVDA",
    tokens: [{ coinId: "nvidia-xstock", symbol: "NVDAX", issuerId: "xstocks-ecosystem", issuerName: "xStocks", mint: NVDAX }],
  },
];

const price: PriceResult = {
  token: {
    mint: NVDAX,
    pricePerShareUsd: 150,
    multiplier: { current: MULTIPLIER, next: null, nextEffectiveAt: null },
    decimals: 8,
    liquidityUsd: 1_000_000,
    observedAt: NOW,
    source: "jupiter",
  },
  stockReference: null,
};

const buyQuote: ExecutionQuote = {
  inputMint: USDC_MINT,
  outputMint: NVDAX,
  inAmountRaw: "100000000",
  outAmountRaw: "66000000",
  inUsd: 100,
  outUsd: 99.9,
  effectivePricePerShareUsd: 151.2,
  feeBps: 10,
  router: "metis",
  observedAt: NOW,
};

function makeDeps(overrides: Partial<TradeDeps["jupiter"]> = {}, rest: Partial<TradeDeps> = {}) {
  const jupiter = {
    getPrices: vi.fn(async () => new Map([[NVDAX, price]])),
    getExecutionQuote: vi.fn(async () => buyQuote),
    getOrder: vi.fn(async () => ({ ...buyQuote, requestId: "req-1", transaction: ORDER_TX })),
    execute: vi.fn(async () => ({ status: "Success" as const, signature: "sig1", code: 0 })),
    ...overrides,
  };
  const deps: TradeDeps = {
    jupiter,
    registry,
    getReference: vi.fn(async () => ({ price: 150, observedAt: NOW - 60_000 })),
    mintDecimals: vi.fn(async () => 8),
    sessionOpen: vi.fn(async () => true),
    priceCache: createPriceCache(),
    quoteLimiter: createIpRateLimiter({ capacity: 100, refillPerMinute: 100 }),
    executeLimiter: createIpRateLimiter({ capacity: 100, refillPerMinute: 100 }),
    now: () => NOW,
    ...rest,
  };
  return { deps, jupiter };
}

const quote = (body: unknown, headers: Record<string, string> = {}) => jsonRequest("http://localhost/api/trade/quote", body, headers);
const exec = (body: unknown) => jsonRequest("http://localhost/api/trade/execute", body);

describe("handleQuote", () => {
  it("returns a buy quote without an order when no taker is given", async () => {
    const { deps, jupiter } = makeDeps();
    const response = await handleQuote(quote({ mint: NVDAX, side: "buy", sizeUsd: 100 }), deps);
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    const body = await response.json();
    expect(body).toEqual({
      mint: NVDAX,
      side: "buy",
      sizeUsd: 100,
      input: { mint: USDC_MINT, symbol: "USDC", decimals: 6, amountRaw: "100000000", amountUi: 100, usd: 100 },
      output: { mint: NVDAX, symbol: "NVDAX", decimals: 8, amountRaw: "66000000", amountUi: 0.66 * MULTIPLIER, usd: 99.9 },
      minOutput: null,
      effectivePricePerShareUsd: 151.2,
      referencePrice: 150,
      referenceObservedAt: NOW - 60_000,
      referenceSessionOpen: true,
      vsReferencePct: (151.2 / 150 - 1) * 100,
      feeBps: 10,
      router: "metis",
      observedAt: NOW,
      expiresAt: NOW + QUOTE_TTL_MS,
      order: null,
    });
    expect(jupiter.getOrder).not.toHaveBeenCalled();
    expect(jupiter.getExecutionQuote).toHaveBeenCalledWith(
      expect.objectContaining({ inputMint: USDC_MINT, outputMint: NVDAX, amountRaw: 100_000_000n, tokenSide: "output", now: NOW }),
    );
  });

  it("returns the order for a taker and sizes a sell in raw token units with the active multiplier", async () => {
    const sellQuote = { ...buyQuote, inputMint: NVDAX, outputMint: USDC_MINT, inAmountRaw: "66489361", outAmountRaw: "99500000", inUsd: 100, outUsd: 99.5 };
    const { deps, jupiter } = makeDeps({ getOrder: vi.fn(async () => ({ ...sellQuote, requestId: "req-2", transaction: ORDER_TX })) });
    const response = await handleQuote(quote({ mint: NVDAX, side: "sell", sizeUsd: 100, taker: WALLET }), deps);
    const body = await response.json();
    expect(response.status).toBe(200);
    expect(body.order).toEqual({ requestId: "req-2", transaction: ORDER_TX });
    expect(body.input).toMatchObject({ mint: NVDAX, symbol: "NVDAX", amountRaw: "66489361" });
    expect(body.output).toMatchObject({ mint: USDC_MINT, symbol: "USDC", amountUi: 99.5 });
    // $100 / $150 = 0.66666667 shares; / 1.0028 = 0.66480521 UI prescaled; * 1e8 raw
    expect(jupiter.getOrder).toHaveBeenCalledWith(
      expect.objectContaining({ inputMint: NVDAX, outputMint: USDC_MINT, taker: WALLET, amountRaw: 66_480_521n }),
    );
  });

  it("reports whether the reference session is open and null when it cannot be checked", async () => {
    const closed = makeDeps({}, { sessionOpen: vi.fn(async () => false) });
    expect((await (await handleQuote(quote({ mint: NVDAX, side: "buy", sizeUsd: 100 }), closed.deps)).json()).referenceSessionOpen).toBe(false);
    expect(closed.deps.sessionOpen).toHaveBeenCalledWith("stock", NOW);
    const failing = makeDeps({}, { sessionOpen: vi.fn(async () => Promise.reject(new Error("db down"))) });
    expect((await (await handleQuote(quote({ mint: NVDAX, side: "buy", sizeUsd: 100 }), failing.deps)).json()).referenceSessionOpen).toBeNull();
  });

  it("returns null reference fields when no reference is stored or the lookup fails", async () => {
    for (const getReference of [vi.fn(async () => null), vi.fn(async () => Promise.reject(new Error("db down")))]) {
      const { deps } = makeDeps({}, { getReference });
      const body = await (await handleQuote(quote({ mint: NVDAX, side: "buy", sizeUsd: 100 }), deps)).json();
      expect(body.referencePrice).toBeNull();
      expect(body.referenceObservedAt).toBeNull();
      expect(body.vsReferencePct).toBeNull();
    }
  });

  it("returns the slippage-protected minimum output from Jupiter, scaled by the multiplier", async () => {
    const { deps } = makeDeps({ getExecutionQuote: vi.fn(async () => ({ ...buyQuote, minOutAmountRaw: "65670000" })) });
    const body = await (await handleQuote(quote({ mint: NVDAX, side: "buy", sizeUsd: 100 }), deps)).json();
    expect(body.minOutput).toEqual({
      mint: NVDAX,
      symbol: "NVDAX",
      decimals: 8,
      amountRaw: "65670000",
      amountUi: 0.6567 * MULTIPLIER,
      usd: 99.9 * (65_670_000 / 66_000_000),
    });
  });

  it("validates input with 400 and rejects unverified mints with 404 before any upstream call", async () => {
    const { deps, jupiter } = makeDeps();
    expect((await handleQuote(quote({ mint: NVDAX, side: "buy", sizeUsd: 5 }), deps)).status).toBe(400);
    expect((await handleQuote(quote({ mint: NVDAX, side: "buy", sizeUsd: 100, taker: "bad" }), deps)).status).toBe(400);
    expect((await handleQuote(quote("{not json"), deps)).status).toBe(400);
    const unknown = await handleQuote(quote({ mint: LOOKALIKE, side: "buy", sizeUsd: 100 }), deps);
    expect(unknown.status).toBe(404);
    expect(await unknown.json()).toEqual({ error: "Unknown or unverified token mint" });
    expect(jupiter.getPrices).not.toHaveBeenCalled();
  });

  it("maps upstream failures to 422, 429 and 502 without echoing upstream text", async () => {
    const cases: Array<[unknown, number]> = [
      [new NoRouteError("No route for X: SECRET_UPSTREAM_TEXT"), 422],
      [new OrderUnavailableError(1, "metis"), 422],
      [new HttpError(429, "api.jup.ag/swap/v2/order", "SECRET_UPSTREAM_TEXT"), 429],
      [new HttpError(500, "api.jup.ag/swap/v2/order", "SECRET_UPSTREAM_TEXT"), 502],
      [new Error("SECRET_UPSTREAM_TEXT"), 502],
    ];
    const spy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    for (const [error, status] of cases) {
      const { deps } = makeDeps({ getOrder: vi.fn(async () => Promise.reject(error)) });
      const response = await handleQuote(quote({ mint: NVDAX, side: "buy", sizeUsd: 100, taker: WALLET }), deps);
      expect(response.status).toBe(status);
      const text = await response.text();
      expect(text).not.toContain("SECRET_UPSTREAM_TEXT");
    }
    expect(JSON.stringify(spy.mock.calls)).not.toContain("SECRET_UPSTREAM_TEXT");
    spy.mockRestore();
  });

  it("explains an order that Jupiter could not build for this wallet", async () => {
    const { deps } = makeDeps({ getOrder: vi.fn(async () => Promise.reject(new OrderUnavailableError(1, "metis"))) });
    const body = await (await handleQuote(quote({ mint: NVDAX, side: "buy", sizeUsd: 100, taker: WALLET }), deps)).json();
    expect(body).toEqual({ error: "Insufficient input token balance in this wallet" });
  });

  it("returns 422 when the token has no live price", async () => {
    const { deps } = makeDeps({ getPrices: vi.fn(async () => new Map()) });
    expect((await handleQuote(quote({ mint: NVDAX, side: "buy", sizeUsd: 100 }), deps)).status).toBe(422);
  });

  it("fails closed when Jupiter returns a transaction that drains the wallet", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const user = new PublicKey(WALLET);
    const drain = new VersionedTransaction(
      new TransactionMessage({
        payerKey: user,
        recentBlockhash: "11111111111111111111111111111111",
        instructions: [SystemProgram.transfer({ fromPubkey: user, toPubkey: Keypair.generate().publicKey, lamports: 10_000_000_000 })],
      }).compileToV0Message(),
    );
    for (const transaction of [Buffer.from(drain.serialize()).toString("base64"), "AQID", orders.find((order) => order.taker !== WALLET)!.transaction]) {
      const { deps } = makeDeps({ getOrder: vi.fn(async () => ({ ...buyQuote, requestId: "req-x", transaction })) });
      const response = await handleQuote(quote({ mint: NVDAX, side: "buy", sizeUsd: 100, taker: WALLET }), deps);
      expect(response.status).toBe(502);
      expect(await response.json()).toEqual({ error: "Jupiter returned an unexpected transaction" });
    }
    spy.mockRestore();
  });

  it("accepts a real gasless JupiterZ order where Jupiter pays the fee", async () => {
    const gasless = orders.find((order) => order.label === "buy-NVDAX-40000")!;
    const { deps } = makeDeps({ getOrder: vi.fn(async () => ({ ...buyQuote, router: "jupiterz", requestId: "req-z", transaction: gasless.transaction })) });
    const response = await handleQuote(quote({ mint: NVDAX, side: "buy", sizeUsd: 100, taker: gasless.taker }), deps);
    expect(response.status).toBe(200);
    expect((await response.json()).order).toEqual({ requestId: "req-z", transaction: gasless.transaction });
  });

  it("returns 429 when the upstream queue is full", async () => {
    const { deps } = makeDeps({ getOrder: vi.fn(async () => Promise.reject(new QueueFullError())) });
    const response = await handleQuote(quote({ mint: NVDAX, side: "buy", sizeUsd: 100, taker: WALLET }), deps);
    expect(response.status).toBe(429);
  });

  it("stamps the quote time after the upstream response", async () => {
    let t = NOW;
    const { deps } = makeDeps(
      {
        getOrder: vi.fn(async () => {
          t += 4_000;
          return { ...buyQuote, requestId: "req-1", transaction: ORDER_TX };
        }),
      },
      { now: () => t },
    );
    const body = await (await handleQuote(quote({ mint: NVDAX, side: "buy", sizeUsd: 100, taker: WALLET }), deps)).json();
    expect(body.observedAt).toBe(NOW + 4_000);
    expect(body.expiresAt).toBe(NOW + 4_000 + QUOTE_TTL_MS);
  });

  it("caches the price per mint for a few seconds", async () => {
    let t = NOW;
    const { deps, jupiter } = makeDeps({}, { now: () => t });
    await handleQuote(quote({ mint: NVDAX, side: "buy", sizeUsd: 100 }), deps);
    await handleQuote(quote({ mint: NVDAX, side: "buy", sizeUsd: 200 }), deps);
    expect(jupiter.getPrices).toHaveBeenCalledTimes(1);
    t += PRICE_CACHE_TTL_MS;
    await handleQuote(quote({ mint: NVDAX, side: "buy", sizeUsd: 100 }), deps);
    expect(jupiter.getPrices).toHaveBeenCalledTimes(2);
  });

  it("refuses an xStocks token without a live share multiplier", async () => {
    const noMultiplier = { ...price, token: { ...price.token, multiplier: null } };
    const { deps, jupiter } = makeDeps({ getPrices: vi.fn(async () => new Map([[NVDAX, noMultiplier]])) });
    const response = await handleQuote(quote({ mint: NVDAX, side: "buy", sizeUsd: 100 }), deps);
    expect(response.status).toBe(422);
    expect(jupiter.getExecutionQuote).not.toHaveBeenCalled();
  });

  it("checks token decimals against the mint account", async () => {
    const mismatch = makeDeps({}, { mintDecimals: vi.fn(async () => 6) });
    const response = await handleQuote(quote({ mint: NVDAX, side: "buy", sizeUsd: 100 }), mismatch.deps);
    expect(response.status).toBe(502);
    expect(mismatch.jupiter.getExecutionQuote).not.toHaveBeenCalled();

    const notMint = makeDeps({}, { mintDecimals: vi.fn(async () => Promise.reject(new MintAccountError("not a mint"))) });
    expect((await handleQuote(quote({ mint: NVDAX, side: "buy", sizeUsd: 100 }), notMint.deps)).status).toBe(502);

    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const rpcDown = makeDeps({}, { mintDecimals: vi.fn(async () => Promise.reject(new Error("timeout"))) });
    expect((await handleQuote(quote({ mint: NVDAX, side: "buy", sizeUsd: 100 }), rpcDown.deps)).status).toBe(200);
    warn.mockRestore();
  });

  it("keeps concurrent quotes fresh and sheds excess load with 429 instead of queueing", async () => {
    const fetchImpl = vi.fn<typeof fetch>(async (url) => {
      if (new URL(String(url)).pathname.startsWith("/price")) {
        return Response.json({ [NVDAX]: { usdPrice: 150, decimals: 8, scaledUiConfig: { multiplier: MULTIPLIER } } });
      }
      return Response.json({ inputMint: USDC_MINT, outputMint: NVDAX, inAmount: "100000000", outAmount: "66000000", inUsdValue: 100, outUsdValue: 99.9, feeBps: 5, router: "metis" });
    });
    const bounds = { maxQueue: 2, maxWaitMs: 1_000 };
    const jupiter = createJupiterClient({
      fetchImpl,
      rateLimiter: createRateLimiter(100, Date.now, bounds),
      orderRateLimiter: createRateLimiter(100, Date.now, bounds),
    });
    const { deps } = makeDeps({}, { now: Date.now });
    deps.jupiter = jupiter;
    const results = await Promise.all(
      Array.from({ length: 8 }, async (_, i) => {
        const response = await handleQuote(quote({ mint: NVDAX, side: "buy", sizeUsd: 100 }, { "x-forwarded-for": `10.0.0.${i}` }), deps);
        const body = await response.json();
        return { status: response.status, ttlLeft: response.status === 200 ? body.expiresAt - Date.now() : null };
      }),
    );
    expect(results.filter((r) => r.status === 200)).toHaveLength(3);
    expect(results.filter((r) => r.status === 429)).toHaveLength(5);
    for (const r of results) if (r.ttlLeft !== null) expect(r.ttlLeft).toBeGreaterThan(QUOTE_TTL_MS - 1_000);
    expect(fetchImpl.mock.calls.filter(([url]) => String(url).includes("/price"))).toHaveLength(1);
  });

  it("rate limits per client IP", async () => {
    const { deps } = makeDeps({}, { quoteLimiter: createIpRateLimiter({ capacity: 2, refillPerMinute: 2, now: () => 0 }) });
    const from = (ip: string) => quote({ mint: NVDAX, side: "buy", sizeUsd: 100 }, { "x-forwarded-for": ip });
    expect((await handleQuote(from("1.1.1.1"), deps)).status).toBe(200);
    expect((await handleQuote(from("1.1.1.1"), deps)).status).toBe(200);
    expect((await handleQuote(from("1.1.1.1"), deps)).status).toBe(429);
    expect((await handleQuote(from("2.2.2.2"), deps)).status).toBe(200);
  });
});

describe("handleExecute", () => {
  const signed = testTransaction(true);

  it("relays a signed transaction and returns the signature", async () => {
    const { deps, jupiter } = makeDeps();
    const response = await handleExecute(exec({ requestId: "req-1", signedTransaction: signed }), deps);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ status: "Success", signature: "sig1", error: null });
    expect(jupiter.execute).toHaveBeenCalledWith({ requestId: "req-1", signedTransaction: signed });
  });

  it("maps a failed execution code to our own message", async () => {
    const { deps } = makeDeps({ execute: vi.fn(async () => ({ status: "Failed" as const, signature: null, code: -1005 })) });
    const body = await (await handleExecute(exec({ requestId: "req-1", signedTransaction: signed }), deps)).json();
    expect(body).toEqual({ status: "Failed", signature: null, error: "The transaction expired before landing. Request a new quote." });
  });

  it("rejects unsigned or malformed transactions without calling upstream", async () => {
    const { deps, jupiter } = makeDeps();
    expect((await handleExecute(exec({ requestId: "req-1", signedTransaction: testTransaction(false) }), deps)).status).toBe(400);
    expect((await handleExecute(exec({ requestId: "", signedTransaction: signed }), deps)).status).toBe(400);
    expect((await handleExecute(exec({ requestId: "req-1" }), deps)).status).toBe(400);
    expect(jupiter.execute).not.toHaveBeenCalled();
  });

  it("returns 502 with an unknown-status warning on transport failure and never logs the transaction", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const { deps } = makeDeps({ execute: vi.fn(async () => Promise.reject(new HttpError(0, "api.jup.ag/swap/v2/execute", "timeout"))) });
    const response = await handleExecute(exec({ requestId: "req-1", signedTransaction: signed }), deps);
    expect(response.status).toBe(502);
    expect((await response.json()).error).toMatch(/unknown/i);
    expect(JSON.stringify(spy.mock.calls)).not.toContain(signed.slice(0, 40));
    spy.mockRestore();
  });

  it("rate limits executes per client IP", async () => {
    const { deps } = makeDeps({}, { executeLimiter: createIpRateLimiter({ capacity: 1, refillPerMinute: 1, now: () => 0 }) });
    expect((await handleExecute(exec({ requestId: "req-1", signedTransaction: signed }), deps)).status).toBe(200);
    expect((await handleExecute(exec({ requestId: "req-1", signedTransaction: signed }), deps)).status).toBe(429);
  });
});
