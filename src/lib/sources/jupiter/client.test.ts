import { describe, expect, it, vi } from "vitest";
import type { ScaledUiMultiplier } from "@/lib/domain/types";
import type { RateLimiter } from "@/lib/sources/rate-limit";
import { createJupiterClient, NoRouteError, sellAmountRaw, uiToRaw, USDC_MINT } from "./client";
import orderBuy100 from "./__fixtures__/order-buy-100.json";
import orderSell from "./__fixtures__/order-sell-65000000.json";
import price from "./__fixtures__/price.json";
import searchNvdax from "./__fixtures__/search-nvdax.json";

const NVDAX = "Xsc9qvGR1efVDFGLrVsmkzv3qi45LTBjeUKSPmx9qEh";
const EFFECTIVE_AT = Date.parse("2026-12-02T01:30:00Z");
const AFTER = EFFECTIVE_AT + 60_000;
const BEFORE = EFFECTIVE_AT - 60_000;
const NVDAX_MULTIPLIER: ScaledUiMultiplier = {
  current: 1.001701196801074,
  next: 1.0028200945446666,
  nextEffectiveAt: EFFECTIVE_AT,
};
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
  const client = createJupiterClient({ apiKey, fetchImpl, rateLimiter: immediate, orderRateLimiter: immediate });
  const urls = () => fetchImpl.mock.calls.map(([url]) => new URL(String(url)));
  return { client, fetchImpl, urls };
}

const BASE58 = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
const fakeMint = (i: number) => `Fake${"1".repeat(36)}${BASE58[Math.floor(i / 58)]}${BASE58[i % 58]}`;

describe("jupiter getPrices", () => {
  it("parses a scaled xStock with stockData", async () => {
    const { client } = clientWith([{ body: price }]);
    const prices = await client.getPrices([NVDAX], AFTER);
    expect(prices.get(NVDAX)).toEqual({
      token: {
        mint: NVDAX,
        pricePerShareUsd: 152.65475709369179,
        multiplier: NVDAX_MULTIPLIER,
        decimals: 8,
        liquidityUsd: 2916985.8052251786,
        observedAt: AFTER,
        source: "jupiter",
      },
      stockReference: { price: 152.765, observedAt: Date.parse("2026-12-02T09:06:23.318Z") },
    });
  });

  it("parses a token without scaledUiConfig or stockData", async () => {
    const { client } = clientWith([{ body: price }]);
    const usdc = (await client.getPrices([USDC_MINT], AFTER)).get(USDC_MINT);
    expect(usdc?.token.multiplier).toBeNull();
    expect(usdc?.token.decimals).toBe(6);
    expect(usdc?.token.pricePerShareUsd).toBe(0.9995725394584906);
    expect(usdc?.stockReference).toBeNull();
  });

  it("omits mints the API does not price", async () => {
    const { client } = clientWith([{ body: { [NVDAX]: price[NVDAX] } }]);
    const prices = await client.getPrices([NVDAX, USDC_MINT], AFTER);
    expect([...prices.keys()]).toEqual([NVDAX]);
  });

  it("treats a multiplier without a pending change as current only", async () => {
    const entry = { ...price[NVDAX], scaledUiConfig: { multiplier: 1.0017, newMultiplier: null, newMultiplierEffectiveAt: null } };
    const { client } = clientWith([{ body: { [NVDAX]: entry } }]);
    const quote = (await client.getPrices([NVDAX], AFTER)).get(NVDAX);
    expect(quote?.token.multiplier).toEqual({ current: 1.0017, next: null, nextEffectiveAt: null });
  });

  it("batches requests at 50 mints and dedupes", async () => {
    const mints = Array.from({ length: 120 }, (_, i) => fakeMint(i));
    expect(new Set(mints).size).toBe(120);
    const { client, urls } = clientWith([{ body: {} }, { body: {} }, { body: {} }]);
    await client.getPrices([...mints, mints[0]], AFTER);
    expect(urls().map((u) => u.searchParams.get("ids")!.split(",").length)).toEqual([50, 50, 20]);
    expect(urls()[0].pathname).toBe("/price/v3");
  });

  it("skips malformed entries without dropping the rest of the batch", async () => {
    const { client } = clientWith([
      { body: { [NVDAX]: price[NVDAX], [USDC_MINT]: { decimals: 6, liquidity: 10 }, [fakeMint(1)]: { usdPrice: "152.6", decimals: 8 } } },
    ]);
    const prices = await client.getPrices([NVDAX, USDC_MINT, fakeMint(1)], AFTER);
    expect([...prices.keys()]).toEqual([NVDAX]);
  });

  it("rejects a non-object price response and invalid mints", async () => {
    const { client } = clientWith([{ body: [1, 2, 3] }]);
    await expect(client.getPrices([NVDAX], AFTER)).rejects.toThrow(/Unexpected response shape/);
    await expect(client.getPrices(["not a mint"], AFTER)).rejects.toThrow(RangeError);
  });

  it("sends the api key only as a header", async () => {
    const { client, fetchImpl } = clientWith([{ body: price }], "test-jupiter-key");
    await client.getPrices([NVDAX], AFTER);
    const [url, init] = fetchImpl.mock.calls[0];
    expect(String(url)).not.toContain("test-jupiter-key");
    expect((init?.headers as Record<string, string>)["x-api-key"]).toBe("test-jupiter-key");
  });
});

describe("jupiter getExecutionQuote", () => {
  const buyRequest = {
    inputMint: USDC_MINT,
    outputMint: NVDAX,
    amountRaw: "100000000",
    inputDecimals: 6,
    outputDecimals: 8,
    inputMultiplier: null,
    outputMultiplier: NVDAX_MULTIPLIER,
    tokenSide: "output" as const,
  };

  it("computes the buy price from inUsdValue and scaled output shares", async () => {
    const { client, urls } = clientWith([{ body: orderBuy100 }]);
    const quote = await client.getExecutionQuote({ ...buyRequest, now: AFTER });
    // 65181971 raw / 1e8 * 1.0028200945446666 = 0.653658 shares; 99.95725394584906 / 0.653658 = 152.9198
    expect(quote.effectivePricePerShareUsd).toBeCloseTo(99.95725394584906 / (0.65181971 * 1.0028200945446666), 9);
    expect(quote.effectivePricePerShareUsd).toBeCloseTo(152.9198, 3);
    expect(quote).toMatchObject({
      inAmountRaw: "100000000",
      outAmountRaw: "65181971",
      inUsd: 99.95725394584906,
      outUsd: 99.85604958361245,
      feeBps: 10,
      router: "metis",
      observedAt: AFTER,
    });
    expect(urls()[0].searchParams.get("amount")).toBe("100000000");
    expect(urls()[0].searchParams.has("taker")).toBe(false);
  });

  it("uses the old multiplier before the switch time", async () => {
    const { client } = clientWith([{ body: orderBuy100 }]);
    const quote = await client.getExecutionQuote({ ...buyRequest, now: BEFORE });
    expect(quote.effectivePricePerShareUsd).toBeCloseTo(99.95725394584906 / (0.65181971 * 1.001701196801074), 9);
    expect(quote.effectivePricePerShareUsd).toBeCloseTo(153.0906, 3);
  });

  it("computes the sell price from outUsdValue and scaled input shares", async () => {
    const { client } = clientWith([{ body: orderSell }]);
    const quote = await client.getExecutionQuote({
      inputMint: NVDAX,
      outputMint: USDC_MINT,
      amountRaw: 65000000n,
      inputDecimals: 8,
      outputDecimals: 6,
      inputMultiplier: NVDAX_MULTIPLIER,
      outputMultiplier: null,
      tokenSide: "input",
      now: AFTER,
    });
    // 0.65 * 1.0028200945446666 = 0.651833 shares; 99.48534275033859 / 0.651833 = 152.6240
    expect(quote.effectivePricePerShareUsd).toBeCloseTo(99.48534275033859 / (0.65 * 1.0028200945446666), 9);
    expect(quote.effectivePricePerShareUsd).toBeCloseTo(152.624, 3);
  });

  it("ignores priceImpact entirely", async () => {
    const { client } = clientWith([{ body: { ...orderBuy100, priceImpact: -50, priceImpactPct: "-0.5" } }]);
    const quote = await client.getExecutionQuote({ ...buyRequest, now: AFTER });
    expect(quote.effectivePricePerShareUsd).toBeCloseTo(152.9198, 3);
  });

  it("maps 4xx and error bodies to NoRouteError", async () => {
    const { client } = clientWith([
      { status: 400, body: { error: "inputMint or outputMint is not a valid token mint" } },
      { body: { errorCode: "NO_ROUTES_FOUND", error: "No routes found" } },
      { body: { ...orderBuy100, outAmount: "0" } },
    ]);
    for (let i = 0; i < 3; i++) {
      await expect(client.getExecutionQuote({ ...buyRequest, now: AFTER })).rejects.toBeInstanceOf(NoRouteError);
    }
  });

  it("rejects malformed orders and mismatched mints", async () => {
    const { client } = clientWith([
      { body: { ...orderBuy100, outAmount: 65181971 } },
      { body: { ...orderBuy100, outputMint: fakeMint(1) } },
    ]);
    await expect(client.getExecutionQuote({ ...buyRequest, now: AFTER })).rejects.toThrow(/Unexpected response shape/);
    await expect(client.getExecutionQuote({ ...buyRequest, now: AFTER })).rejects.toThrow(/mismatched mints/);
  });
});

describe("jupiter buildLadder", () => {
  const multiplier: ScaledUiMultiplier = { current: 1, next: 1.25, nextEffectiveAt: 1_000 };

  it("converts sell sizes to raw units with the active multiplier", () => {
    // $100 / $150 = 0.6666666667 shares; / 1.25 = 0.5333333333 UI prescaled; * 1e8 = 53333333
    expect(sellAmountRaw(100, 150, multiplier, 8, 2_000)).toBe(53333333n);
    expect(sellAmountRaw(100, 150, multiplier, 8, 500)).toBe(66666667n);
    expect(sellAmountRaw(5000, 152.65, null, 8, 0)).toBe(3275466754n);
    expect(uiToRaw(5000, 6)).toBe(5000000000n);
    expect(() => uiToRaw(Number.NaN, 6)).toThrow(RangeError);
  });

  it("requests sell quotes with converted raw amounts and skips sizes with no route", async () => {
    const { client, urls } = clientWith([
      { body: { ...orderSell, inputMint: NVDAX, outputMint: USDC_MINT, inAmount: "53333333" } },
      { status: 400, body: { error: "no route" } },
    ]);
    const result = await client.buildLadder({
      tokenMint: NVDAX,
      tokenDecimals: 8,
      tokenMultiplier: multiplier,
      tokenPricePerShareUsd: 150,
      side: "sell",
      sizesUsd: [100, 5000, -1],
      now: 2_000,
    });
    expect(urls().map((u) => [u.searchParams.get("inputMint"), u.searchParams.get("amount")])).toEqual([
      [NVDAX, "53333333"],
      [NVDAX, "2666666667"],
    ]);
    expect(result.points).toEqual([
      { sizeUsd: 100, effectivePricePerShareUsd: 99.48534275033859 / (0.53333333 * 1.25) },
    ]);
    expect(result.skipped.map((s) => s.sizeUsd)).toEqual([5000, -1]);
  });

  it("requests buy quotes in USDC raw units", async () => {
    const { client, urls } = clientWith([{ body: orderBuy100 }, { body: { ...orderBuy100, inAmount: "5000000000" } }]);
    const result = await client.buildLadder({
      tokenMint: NVDAX,
      tokenDecimals: 8,
      tokenMultiplier: NVDAX_MULTIPLIER,
      tokenPricePerShareUsd: 152.65,
      side: "buy",
      sizesUsd: [100, 5000],
      now: AFTER,
    });
    expect(urls().map((u) => [u.searchParams.get("inputMint"), u.searchParams.get("amount")])).toEqual([
      [USDC_MINT, "100000000"],
      [USDC_MINT, "5000000000"],
    ]);
    expect(result.points).toHaveLength(2);
    expect(result.skipped).toEqual([]);
  });

  it("rethrows errors that are not a missing route", async () => {
    const { client } = clientWith([{ body: { unexpected: true } }]);
    await expect(
      client.buildLadder({
        tokenMint: NVDAX,
        tokenDecimals: 8,
        tokenMultiplier: null,
        tokenPricePerShareUsd: 150,
        side: "buy",
        sizesUsd: [100],
        now: AFTER,
      }),
    ).rejects.toThrow(/Unexpected response shape/);
  });
});

describe("jupiter findLookalikes", () => {
  it("returns matching tokens that are not verified mints", async () => {
    const other = { id: fakeMint(7), symbol: "AAPLx", name: "Apple xStock", tags: ["verified"], isVerified: true };
    const { client, urls } = clientWith([{ body: [...searchNvdax, other] }]);
    const lookalikes = await client.findLookalikes({ query: "nvdax", verifiedMints: new Set([NVDAX]) });
    expect(urls()[0].pathname).toBe("/tokens/v2/search");
    expect(urls()[0].searchParams.get("query")).toBe("nvdax");
    expect(lookalikes.map((l) => l.mint)).not.toContain(NVDAX);
    expect(lookalikes.map((l) => l.mint)).not.toContain(other.id);
    expect(lookalikes).toHaveLength(searchNvdax.length - 1);
    expect(lookalikes[0]).toEqual({
      mint: "CcbcfCwriT3xXuVi6y71t8e6fKt7trshEYqwH6Cmpump",
      symbol: "NVDAx",
      name: "NVIDIA xStock.",
      isVerified: false,
      tags: ["unknown", "token-2022"],
    });
  });

  it("rejects a malformed search response", async () => {
    const { client } = clientWith([{ body: { tokens: [] } }]);
    await expect(client.findLookalikes({ query: "NVDAx", verifiedMints: new Set() })).rejects.toThrow(/Unexpected response shape/);
  });
});

describe("listTaggedTokens", () => {
  it("returns well-formed mints with their creator and drops malformed ids", async () => {
    const { client, urls } = clientWith([
      {
        body: [
          { id: NVDAX, symbol: "NVDAx", name: "NVIDIA xStock", tags: ["verified"], isVerified: true, liquidity: 10, dev: "4wa8FTHDBLNf1DCAWhNbqJ5ZRGkV8TQX1TaF2VMpNttM" },
          { id: "not-a-mint", symbol: "BAD", name: "Bad" },
        ],
      },
    ]);
    await expect(client.listTaggedTokens("verified")).resolves.toEqual([
      { mint: NVDAX, symbol: "NVDAx", name: "NVIDIA xStock", tags: ["verified"], isVerified: true, liquidityUsd: 10, dev: "4wa8FTHDBLNf1DCAWhNbqJ5ZRGkV8TQX1TaF2VMpNttM" },
    ]);
    expect(urls()[0].pathname).toBe("/tokens/v2/tag");
    expect(urls()[0].searchParams.get("query")).toBe("verified");
  });

  it("refuses unsafe tags before calling Jupiter", async () => {
    const { client, fetchImpl } = clientWith([]);
    await expect(client.listTaggedTokens("verified&x=1")).rejects.toThrow(RangeError);
    expect(fetchImpl).not.toHaveBeenCalled();
  });
});
