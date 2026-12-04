import { describe, expect, it, vi } from "vitest";
import type { Asset, ExecutionQuote } from "@/lib/domain/types";
import { HttpError } from "@/lib/sources/http";
import { NoRouteError, OrderUnavailableError, USDC_MINT, type PriceResult } from "@/lib/sources/jupiter/client";
import { createIpRateLimiter } from "./rate-limit";
import { handleExecute, handleQuote, QUOTE_TTL_MS, type TradeDeps } from "./server";
import { jsonRequest, testTransaction } from "./test-utils";

const NVDAX = "Xsc9qvGR1efVDFGLrVsmkzv3qi45LTBjeUKSPmx9qEh";
const LOOKALIKE = "Fake1111111111111111111111111111111111111111";
const WALLET = "9WzDXwBbmkg8ZTbNMqUxvQRAyrZzDsGYdLVL9zYtAWWM";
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
    getOrder: vi.fn(async () => ({ ...buyQuote, requestId: "req-1", transaction: "AQID" })),
    execute: vi.fn(async () => ({ status: "Success" as const, signature: "sig1", code: 0 })),
    ...overrides,
  };
  const deps: TradeDeps = {
    jupiter,
    registry,
    getReference: vi.fn(async () => ({ price: 150, observedAt: NOW - 60_000 })),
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
    const { deps, jupiter } = makeDeps({ getOrder: vi.fn(async () => ({ ...sellQuote, requestId: "req-2", transaction: "AQID" })) });
    const response = await handleQuote(quote({ mint: NVDAX, side: "sell", sizeUsd: 100, taker: WALLET }), deps);
    const body = await response.json();
    expect(response.status).toBe(200);
    expect(body.order).toEqual({ requestId: "req-2", transaction: "AQID" });
    expect(body.input).toMatchObject({ mint: NVDAX, symbol: "NVDAX", amountRaw: "66489361" });
    expect(body.output).toMatchObject({ mint: USDC_MINT, symbol: "USDC", amountUi: 99.5 });
    // $100 / $150 = 0.66666667 shares; / 1.0028 = 0.66480521 UI prescaled; * 1e8 raw
    expect(jupiter.getOrder).toHaveBeenCalledWith(
      expect.objectContaining({ inputMint: NVDAX, outputMint: USDC_MINT, taker: WALLET, amountRaw: 66_480_521n }),
    );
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
