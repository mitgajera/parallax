import { afterEach, describe, expect, it, vi } from "vitest";
import type { OnchainTokenPrice } from "@/lib/sources/coingecko/client";
import type { PriceResult } from "@/lib/sources/jupiter/client";
import { createMintScaleReader, parseMintScale, type MintScale } from "./mint-scale";
import { fillFromCoinGecko, MAX_ONCHAIN_LIQUIDITY_USD, MIN_ONCHAIN_RESERVE_USD } from "./onchain-fallback";

const NOW = Date.parse("2026-12-03T16:00:00Z");
const JUP = "Xsc9qvGR1efVDFGLrVsmkzv3qi45LTBjeUKSPmx9qEh";
const PLAIN = "gEGtLTPNQ7jcg25zTetkbmF7teoDLcrfTnQfmn2ondo";
const SCALED_ONE = "CoiNzDC8qN2NiBy4ExBPHyVRFNq8J3Pvubq4HurSiVNq";
const SCALED_TEN = "XsDoVfqeBukxuZHWhdvWHBhgEHjGNst4MLodqsJHzoB";
const TOKEN_2022 = "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb";

function jupiterPrice(mint: string, price: number): PriceResult {
  return {
    token: { mint, pricePerShareUsd: price, multiplier: null, decimals: 8, liquidityUsd: 1_000, observedAt: NOW, source: "jupiter" },
    stockReference: null,
  };
}

const scales = new Map<string, MintScale>([
  [PLAIN, { decimals: 9, multiplier: null }],
  [SCALED_ONE, { decimals: 8, multiplier: { current: 1, next: 1, nextEffectiveAt: 0 } }],
  [SCALED_TEN, { decimals: 8, multiplier: { current: 10, next: 10, nextEffectiveAt: 0 } }],
  [JUP, { decimals: 8, multiplier: null }],
]);

function setup(quotes: Record<string, OnchainTokenPrice>, options: { fail?: "prices" | "scales"; maxRequests?: number } = {}) {
  const getOnchainTokenPrices = vi.fn(async (mints: string[]) => {
    if (options.fail === "prices") throw new TypeError("network down for https://example.invalid/?x_cg_pro_api_key=secret");
    return new Map(mints.filter((m) => quotes[m]).map((m) => [m, quotes[m]]));
  });
  const reader = vi.fn(async (mints: string[]) => {
    if (options.fail === "scales") throw new RangeError("rpc down");
    return new Map(mints.filter((m) => scales.has(m)).map((m) => [m, scales.get(m)!]));
  });
  return { deps: { coingecko: { getOnchainTokenPrices }, mintScales: () => reader, maxRequests: options.maxRequests }, getOnchainTokenPrices, reader };
}

afterEach(() => vi.restoreAllMocks());

describe("fillFromCoinGecko", () => {
  it("asks only for mints Jupiter did not price and never overrides a Jupiter price", async () => {
    const { deps, getOnchainTokenPrices } = setup({ [JUP]: { priceUsd: 999, reserveUsd: 1 }, [PLAIN]: { priceUsd: 42.5, reserveUsd: 3_000 } });
    const prices = new Map([[JUP, jupiterPrice(JUP, 153.43)]]);
    const filled = await fillFromCoinGecko(deps, [JUP, PLAIN, PLAIN], prices, NOW);
    expect(getOnchainTokenPrices).toHaveBeenCalledWith([PLAIN]);
    expect(filled).toBe(1);
    expect(prices.get(JUP)!.token.pricePerShareUsd).toBe(153.43);
    expect(prices.get(JUP)!.token.source).toBe("jupiter");
    expect(prices.get(PLAIN)).toEqual({
      token: { mint: PLAIN, pricePerShareUsd: 42.5, multiplier: null, decimals: 9, liquidityUsd: 3_000, observedAt: NOW, source: "coingecko" },
      stockReference: null,
    });
  });

  it("skips the call entirely when every mint is already priced or the client lacks the method", async () => {
    const { deps, getOnchainTokenPrices, reader } = setup({});
    await expect(fillFromCoinGecko(deps, [JUP], new Map([[JUP, jupiterPrice(JUP, 1)]]), NOW)).resolves.toBe(0);
    expect(getOnchainTokenPrices).not.toHaveBeenCalled();
    await expect(fillFromCoinGecko({ coingecko: {}, mintScales: () => reader }, [PLAIN], new Map(), NOW)).resolves.toBe(0);
    expect(reader).not.toHaveBeenCalled();
  });

  it("accepts a scaled UI mint only when its active multiplier is exactly 1", async () => {
    const { deps } = setup({ [SCALED_ONE]: { priceUsd: 101.2, reserveUsd: 2_000 }, [SCALED_TEN]: { priceUsd: 600, reserveUsd: 5_000 } });
    const prices = new Map<string, PriceResult>();
    expect(await fillFromCoinGecko(deps, [SCALED_ONE, SCALED_TEN], prices, NOW)).toBe(1);
    expect(prices.get(SCALED_ONE)!.token.multiplier).toEqual({ current: 1, next: 1, nextEffectiveAt: 0 });
    expect(prices.has(SCALED_TEN)).toBe(false);
  });

  it("rejects a multiplier that is 1 now but has already switched to another value, and accepts one still pending", async () => {
    const SWITCHED = "Sw1tchedMint1111111111111111111111111111111";
    const PENDING = "PendingMint11111111111111111111111111111111";
    scales.set(SWITCHED, { decimals: 8, multiplier: { current: 1, next: 2, nextEffectiveAt: NOW - 1 } });
    scales.set(PENDING, { decimals: 8, multiplier: { current: 1, next: 2, nextEffectiveAt: NOW + 60_000 } });
    try {
      const { deps } = setup({ [SWITCHED]: { priceUsd: 10, reserveUsd: 2_000 }, [PENDING]: { priceUsd: 10, reserveUsd: 2_000 } });
      const prices = new Map<string, PriceResult>();
      expect(await fillFromCoinGecko(deps, [SWITCHED, PENDING], prices, NOW)).toBe(1);
      expect(prices.has(SWITCHED)).toBe(false);
      expect(prices.has(PENDING)).toBe(true);
    } finally {
      scales.delete(SWITCHED);
      scales.delete(PENDING);
    }
  });

  it("caps reported liquidity below the liquid tier", async () => {
    const { deps } = setup({ [PLAIN]: { priceUsd: 42.5, reserveUsd: 90_000 } });
    const prices = new Map<string, PriceResult>();
    await fillFromCoinGecko(deps, [PLAIN], prices, NOW);
    expect(prices.get(PLAIN)!.token.liquidityUsd).toBe(MAX_ONCHAIN_LIQUIDITY_USD);
  });

  it("ignores pools under the reserve floor without reading mint scales", async () => {
    const { deps } = setup({ [PLAIN]: { priceUsd: 42.5, reserveUsd: MIN_ONCHAIN_RESERVE_USD - 1 } });
    const reader = vi.fn(deps.mintScales());
    const prices = new Map<string, PriceResult>();
    expect(await fillFromCoinGecko({ ...deps, mintScales: () => reader }, [PLAIN], prices, NOW)).toBe(0);
    expect(prices.size).toBe(0);
    expect(reader).not.toHaveBeenCalled();
  });

  it("drops a mint whose scale cannot be verified", async () => {
    const unknown = "Mint1111111111111111111111111111111111111111";
    const { deps } = setup({ [unknown]: { priceUsd: 5, reserveUsd: 2_000 } });
    const prices = new Map<string, PriceResult>();
    expect(await fillFromCoinGecko(deps, [unknown], prices, NOW)).toBe(0);
    expect(prices.size).toBe(0);
  });

  it("leaves mints unpriced and logs only the error name when CoinGecko or the RPC fails", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    for (const fail of ["prices", "scales"] as const) {
      const { deps } = setup({ [PLAIN]: { priceUsd: 42.5, reserveUsd: 3_000 } }, { fail });
      const prices = new Map<string, PriceResult>();
      await expect(fillFromCoinGecko(deps, [PLAIN], prices, NOW)).resolves.toBe(0);
      expect(prices.size).toBe(0);
    }
    expect(log.mock.calls).toEqual([
      ["coingecko onchain fallback failed:", { name: "TypeError" }],
      ["mint scale read failed:", { name: "RangeError" }],
    ]);
  });

  it("caps the mints sent per run at maxRequests batches", async () => {
    const { deps, getOnchainTokenPrices } = setup({}, { maxRequests: 2 });
    const mints = Array.from({ length: 450 }, (_, i) => `mint-${i}`);
    await fillFromCoinGecko(deps, mints, new Map(), NOW);
    expect(getOnchainTokenPrices.mock.calls[0][0]).toHaveLength(200);
    const zero = setup({}, { maxRequests: 0 });
    await fillFromCoinGecko(zero.deps, mints, new Map(), NOW);
    expect(zero.getOnchainTokenPrices).not.toHaveBeenCalled();
  });
});

describe("parseMintScale", () => {
  const mintData = (info: Record<string, unknown>) => ({ parsed: { type: "mint", info: { decimals: 8, ...info } } });

  it("reads decimals and the scaled UI config, including a pending multiplier", () => {
    expect(parseMintScale({ owner: TOKEN_2022, data: mintData({}) })).toEqual({ decimals: 8, multiplier: null });
    const scaled = parseMintScale({
      owner: TOKEN_2022,
      data: mintData({
        extensions: [
          { extension: "metadataPointer", state: {} },
          { extension: "scaledUiAmountConfig", state: { multiplier: "1", newMultiplier: "1.0028", newMultiplierEffectiveTimestamp: 1_800_000_000 } },
        ],
      }),
    });
    expect(scaled).toEqual({ decimals: 8, multiplier: { current: 1, next: 1.0028, nextEffectiveAt: 1_800_000_000_000 } });
  });

  it("rejects mints with an extension that changes the displayed amount, such as interest bearing", () => {
    const ext = (extension: string) => parseMintScale({ owner: TOKEN_2022, data: mintData({ extensions: [{ extension, state: {} }] }) });
    expect(ext("interestBearingConfig")).toBeNull();
    expect(ext("someFutureExtension")).toBeNull();
    expect(ext("transferFeeConfig")).toEqual({ decimals: 8, multiplier: null });
  });

  it("rejects non-token owners, non-mints and malformed or non-positive multipliers", () => {
    expect(parseMintScale(null)).toBeNull();
    expect(parseMintScale({ owner: "11111111111111111111111111111111", data: mintData({}) })).toBeNull();
    expect(parseMintScale({ owner: TOKEN_2022, data: { parsed: { type: "account", info: {} } } })).toBeNull();
    for (const state of [{ multiplier: "0", newMultiplier: "1", newMultiplierEffectiveTimestamp: 0 }, { multiplier: "NaN", newMultiplier: "1", newMultiplierEffectiveTimestamp: 0 }, { multiplier: "1" }]) {
      expect(parseMintScale({ owner: TOKEN_2022, data: mintData({ extensions: [{ extension: "scaledUiAmountConfig", state }] }) })).toBeNull();
    }
  });
});

describe("createMintScaleReader", () => {
  it("batches getMultipleAccounts and rejects a mismatched response", async () => {
    const fetchImpl = vi.fn(async (_url: string | URL | Request, init?: RequestInit) => {
      const [batch] = JSON.parse(String(init!.body)).params as [string[]];
      const value = batch.map(() => ({ owner: TOKEN_2022, data: { parsed: { type: "mint", info: { decimals: 6 } } } }));
      return new Response(JSON.stringify({ result: { value } }), { status: 200 });
    });
    const read = createMintScaleReader({ rpcUrl: "https://rpc.invalid", fetchImpl });
    const mints = Array.from({ length: 150 }, (_, i) => `m${i}`);
    expect((await read(mints)).size).toBe(150);
    expect(fetchImpl).toHaveBeenCalledTimes(2);

    const short = vi.fn(async () => new Response(JSON.stringify({ result: { value: [] } }), { status: 200 }));
    await expect(createMintScaleReader({ rpcUrl: "https://rpc.invalid", fetchImpl: short })([PLAIN])).rejects.toThrow(/unexpected/);
  });
});
