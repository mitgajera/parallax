import { PublicKey } from "@solana/web3.js";
import { describe, expect, it } from "vitest";
import { jsonRequest, testTransaction } from "./test-utils";
import { TRADE_MAX_USD, TRADE_MIN_USD } from "./types";
import {
  BodyError,
  executeRequestSchema,
  hasSignature,
  isWalletAddress,
  MAX_BODY_BYTES,
  quoteRequestSchema,
  readJsonBody,
} from "./validate";

const NVDAX = "Xsc9qvGR1efVDFGLrVsmkzv3qi45LTBjeUKSPmx9qEh";
const WALLET = "9WzDXwBbmkg8ZTbNMqUxvQRAyrZzDsGYdLVL9zYtAWWM";

describe("isWalletAddress", () => {
  it("accepts an on-curve base58 public key", () => {
    expect(isWalletAddress(WALLET)).toBe(true);
  });

  it("rejects malformed, non-canonical and off-curve keys", () => {
    expect(isWalletAddress("not-a-key")).toBe(false);
    expect(isWalletAddress("0OIl" + WALLET.slice(4))).toBe(false);
    expect(isWalletAddress(WALLET + "1")).toBe(false);
    const [pda] = PublicKey.findProgramAddressSync([Buffer.from("seed")], new PublicKey(NVDAX));
    expect(isWalletAddress(pda.toBase58())).toBe(false);
  });
});

describe("quoteRequestSchema", () => {
  const valid = { mint: NVDAX, side: "buy", sizeUsd: 100 };

  it("accepts a valid request with or without a taker", () => {
    expect(quoteRequestSchema.safeParse(valid).success).toBe(true);
    expect(quoteRequestSchema.safeParse({ ...valid, side: "sell", taker: WALLET }).success).toBe(true);
  });

  it("enforces size bounds and finiteness", () => {
    expect(quoteRequestSchema.safeParse({ ...valid, sizeUsd: TRADE_MIN_USD }).success).toBe(true);
    expect(quoteRequestSchema.safeParse({ ...valid, sizeUsd: TRADE_MAX_USD }).success).toBe(true);
    for (const sizeUsd of [TRADE_MIN_USD - 0.01, TRADE_MAX_USD + 0.01, Number.NaN, Infinity, "100", null]) {
      expect(quoteRequestSchema.safeParse({ ...valid, sizeUsd }).success).toBe(false);
    }
  });

  it("rejects bad sides, mints, takers and unknown fields", () => {
    expect(quoteRequestSchema.safeParse({ ...valid, side: "short" }).success).toBe(false);
    expect(quoteRequestSchema.safeParse({ ...valid, mint: "abc" }).success).toBe(false);
    expect(quoteRequestSchema.safeParse({ ...valid, taker: "abc" }).success).toBe(false);
    expect(quoteRequestSchema.safeParse({ ...valid, taker: "" }).success).toBe(false);
    expect(quoteRequestSchema.safeParse({ ...valid, slippageBps: 5000 }).success).toBe(false);
  });
});

describe("executeRequestSchema", () => {
  const signed = testTransaction(true);

  it("accepts a signed versioned transaction and a plain request id", () => {
    expect(hasSignature(signed)).toBe(true);
    expect(executeRequestSchema.safeParse({ requestId: "01a23602-118b-710e-9d23-7ba3de0fa240", signedTransaction: signed }).success).toBe(true);
  });

  it("rejects unsigned, non-transaction, non-base64 and oversized payloads", () => {
    const parse = (signedTransaction: string) => executeRequestSchema.safeParse({ requestId: "r1", signedTransaction }).success;
    expect(parse(testTransaction(false))).toBe(false);
    expect(parse(Buffer.from("hello world").toString("base64"))).toBe(false);
    expect(parse("not base64!")).toBe(false);
    expect(parse("")).toBe(false);
    expect(parse("A".repeat(4100))).toBe(false);
  });

  it("rejects empty, long or odd request ids", () => {
    const parse = (requestId: string) => executeRequestSchema.safeParse({ requestId, signedTransaction: signed }).success;
    expect(parse("")).toBe(false);
    expect(parse("a".repeat(129))).toBe(false);
    expect(parse("a".repeat(128))).toBe(true);
    expect(parse("../x")).toBe(false);
  });
});

describe("readJsonBody", () => {
  it("parses JSON under the limit", async () => {
    await expect(readJsonBody(jsonRequest("http://x/", { a: 1 }))).resolves.toEqual({ a: 1 });
  });

  it("rejects oversized bodies even without a content-length header", async () => {
    const big = JSON.stringify({ pad: "x".repeat(MAX_BODY_BYTES) });
    const stream = new ReadableStream({
      start(controller) {
        controller.enqueue(new TextEncoder().encode(big));
        controller.close();
      },
    });
    const request = new Request("http://x/", { method: "POST", headers: { "content-type": "application/json" }, body: stream, duplex: "half" } as RequestInit);
    const error = await readJsonBody(request).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(BodyError);
    expect((error as BodyError).status).toBe(413);
  });

  it("rejects a declared oversize length, wrong content type and invalid JSON", async () => {
    const declared = new Request("http://x/", { method: "POST", headers: { "content-type": "application/json", "content-length": String(MAX_BODY_BYTES + 1) }, body: "{}" });
    expect(((await readJsonBody(declared).catch((e: unknown) => e)) as BodyError).status).toBe(413);
    const text = new Request("http://x/", { method: "POST", headers: { "content-type": "text/plain" }, body: "{}" });
    expect(((await readJsonBody(text).catch((e: unknown) => e)) as BodyError).status).toBe(415);
    expect(((await readJsonBody(jsonRequest("http://x/", "{bad")).catch((e: unknown) => e)) as BodyError).status).toBe(400);
  });
});
