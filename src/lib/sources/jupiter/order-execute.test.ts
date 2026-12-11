import { describe, expect, it, vi } from "vitest";
import type { ScaledUiMultiplier } from "@/lib/domain/types";
import { HttpError } from "@/lib/sources/http";
import type { RateLimiter } from "@/lib/sources/rate-limit";
import { createJupiterClient, NoRouteError, OrderUnavailableError, USDC_MINT } from "./client";
import orderBuy100 from "./__fixtures__/order-buy-100.json";

const NVDAX = "Xsc9qvGR1efVDFGLrVsmkzv3qi45LTBjeUKSPmx9qEh";
const TAKER = "9WzDXwBbmkg8ZTbNMqUxvQRAyrZzDsGYdLVL9zYtAWWM";
const OTHER = "2ojv9BAiHUrvsm9gxDe7fJSzbNZSJcxZvf8dqmWGHG8S";
const NOW = Date.parse("2026-12-03T16:00:00Z");
const MULTIPLIER: ScaledUiMultiplier = { current: 1.0028200945446666, next: null, nextEffectiveAt: null };
const immediate: RateLimiter = { schedule: (task) => task() };

type Reply = { status?: number; body: unknown };

function clientWith(replies: Reply[], apiKey?: string) {
  const queue = [...replies];
  const fetchImpl = vi.fn<typeof fetch>(async () => {
    const reply = queue.shift();
    if (!reply) throw new Error("Unexpected extra request");
    return new Response(JSON.stringify(reply.body), {
      status: reply.status ?? 200,
      headers: { "content-type": "application/json" },
    });
  });
  const client = createJupiterClient({ apiKey, fetchImpl, rateLimiter: immediate, orderRateLimiter: immediate, executeRateLimiter: immediate });
  return { client, fetchImpl };
}

const orderRequest = {
  inputMint: USDC_MINT,
  outputMint: NVDAX,
  amountRaw: 100_000_000n,
  inputDecimals: 6,
  outputDecimals: 8,
  inputMultiplier: null,
  outputMultiplier: MULTIPLIER,
  tokenSide: "output" as const,
  taker: TAKER,
  now: NOW,
};

const withTx = { ...orderBuy100, taker: TAKER, transaction: "AQID" };

describe("jupiter getOrder", () => {
  it("returns the execution quote plus the unsigned transaction and request id", async () => {
    const { client, fetchImpl } = clientWith([{ body: withTx }]);
    const order = await client.getOrder(orderRequest);
    expect(order).toMatchObject({
      inAmountRaw: "100000000",
      outAmountRaw: "65181971",
      feeBps: 10,
      router: "metis",
      requestId: orderBuy100.requestId,
      transaction: "AQID",
      observedAt: NOW,
    });
    expect(order.effectivePricePerShareUsd).toBeCloseTo(99.95725394584906 / (0.65181971 * 1.0028200945446666), 9);
    const url = new URL(String(fetchImpl.mock.calls[0][0]));
    expect(url.pathname).toBe("/swap/v2/order");
    expect(url.searchParams.get("taker")).toBe(TAKER);
    expect(url.searchParams.get("amount")).toBe("100000000");
  });

  it("rejects an ExactIn order that spends a different input amount", async () => {
    const { client } = clientWith([{ body: { ...withTx, inAmount: "100000001" } }]);
    await expect(client.getOrder(orderRequest)).rejects.toThrow("Jupiter order returned a different input amount");
  });

  it("ignores priceImpact when pricing an order", async () => {
    const { client } = clientWith([{ body: { ...withTx, priceImpact: -40, priceImpactPct: "-0.4" } }]);
    const order = await client.getOrder(orderRequest);
    expect(order.effectivePricePerShareUsd).toBeCloseTo(152.9198, 3);
  });

  it("reports an order without a transaction as unavailable with the upstream code", async () => {
    const { client } = clientWith([
      { body: { ...withTx, transaction: "", errorCode: 1, errorMessage: "Insufficient funds" } },
      { body: { ...withTx, transaction: null } },
    ]);
    const first = await client.getOrder(orderRequest).catch((error: unknown) => error);
    expect(first).toBeInstanceOf(OrderUnavailableError);
    expect((first as OrderUnavailableError).errorCode).toBe(1);
    const second = await client.getOrder(orderRequest).catch((error: unknown) => error);
    expect((second as OrderUnavailableError).errorCode).toBeNull();
  });

  it("rejects an order built for a different taker or mismatched mints", async () => {
    const { client } = clientWith([{ body: { ...withTx, taker: OTHER } }, { body: { ...withTx, outputMint: OTHER } }]);
    await expect(client.getOrder(orderRequest)).rejects.toThrow(/different taker/);
    await expect(client.getOrder(orderRequest)).rejects.toThrow(/mismatched mints/);
  });

  it("maps error bodies and 4xx to NoRouteError and validates the taker", async () => {
    const { client, fetchImpl } = clientWith([
      { body: { errorCode: "NO_ROUTES_FOUND", error: "No routes found" } },
      { status: 400, body: { error: "bad" } },
    ]);
    await expect(client.getOrder(orderRequest)).rejects.toBeInstanceOf(NoRouteError);
    await expect(client.getOrder(orderRequest)).rejects.toBeInstanceOf(NoRouteError);
    await expect(client.getOrder({ ...orderRequest, taker: "not a key" })).rejects.toBeInstanceOf(RangeError);
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });
});

describe("jupiter execute", () => {
  const input = { signedTransaction: "AQID", requestId: "req-1" };

  it("posts the signed transaction with the key only in headers", async () => {
    const { client, fetchImpl } = clientWith([{ body: { status: "Success", signature: "sig", code: 0, slot: "1" } }], "test-key");
    await expect(client.execute(input)).resolves.toEqual({ status: "Success", signature: "sig", code: 0, inputAmountRaw: null, outputAmountRaw: null });
    const [url, init] = fetchImpl.mock.calls[0];
    expect(String(url)).toBe("https://api.jup.ag/swap/v2/execute");
    expect(init?.method).toBe("POST");
    expect(JSON.parse(String(init?.body))).toEqual(input);
    expect((init?.headers as Record<string, string>)["x-api-key"]).toBe("test-key");
    expect(String(url)).not.toContain("test-key");
    expect(String(init?.body)).not.toContain("test-key");
  });

  it("returns failures with their code and a null signature when absent", async () => {
    const { client } = clientWith([{ body: { status: "Failed", code: -1005, error: "expired" } }]);
    await expect(client.execute(input)).resolves.toEqual({ status: "Failed", signature: null, code: -1005, inputAmountRaw: null, outputAmountRaw: null });
  });

  it("parses a structured failure body even on a non-2xx status", async () => {
    const { client } = clientWith([{ status: 400, body: { status: "Failed", signature: "", code: -2 } }]);
    await expect(client.execute(input)).resolves.toEqual({ status: "Failed", signature: null, code: -2, inputAmountRaw: null, outputAmountRaw: null });
  });

  it("never retries: a 5xx with an unknown body fails after exactly one request", async () => {
    const { client, fetchImpl } = clientWith([{ status: 503, body: { message: "busy" } }, { body: { status: "Success", code: 0 } }]);
    await expect(client.execute(input)).rejects.toBeInstanceOf(HttpError);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it("does not retry a network failure", async () => {
    const fetchImpl = vi.fn<typeof fetch>(async () => {
      throw new TypeError("network down");
    });
    const client = createJupiterClient({ fetchImpl, rateLimiter: immediate, orderRateLimiter: immediate, executeRateLimiter: immediate });
    await expect(client.execute(input)).rejects.toBeInstanceOf(HttpError);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it("rejects empty input without calling upstream", async () => {
    const { client, fetchImpl } = clientWith([]);
    await expect(client.execute({ signedTransaction: "", requestId: "x" })).rejects.toBeInstanceOf(RangeError);
    expect(fetchImpl).not.toHaveBeenCalled();
  });
});
