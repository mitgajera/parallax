import { describe, expect, it } from "vitest";
import type { Asset } from "@/lib/domain/types";
import { buildHoldings, indexRegistry, MAX_SNAPSHOT_AGE_MS, normalizeLabel, unknownMints, type LatestTokenSnapshot } from "./model";

const NOW = Date.parse("2026-12-09T15:00:00Z");
const NVDAX = "Xsc9qvGR1efVDFGLrVsmkzv3qi45LTBjeUKSPmx9qEh";
const NVDAON = "gEGtLTPNQ7jcg25zTetkbmF7teoDLcrfTnQfmn2ondo";
const FAKE = "CcbcfCwriT3xXuVi6y71t8e6fKt7trshEYqwH6Cmpump";
const FAKE_BY_NAME = "LSMMa2dvH5gLySNjUmFv5j6uCEsELJmqHB1imvQ2sxQ";
const USDC = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";

const registry: Asset[] = [
  {
    rwaId: "nvidia",
    name: "Nvidia",
    ticker: "NVDA",
    assetClass: "stock",
    referenceSymbol: "NVDA",
    tokens: [
      { coinId: "nvidia-xstock", symbol: "NVDAX", issuerId: "x", issuerName: "xStocks", mint: NVDAX },
      { coinId: "nvidia-ondo-tokenized-stock", symbol: "NVDAON", issuerId: "o", issuerName: "Ondo Finance", mint: NVDAON },
    ],
  },
];
const index = indexRegistry(registry);

function snapshot(overrides: Partial<LatestTokenSnapshot> = {}): LatestTokenSnapshot {
  return {
    mint: NVDAX,
    tokenPriceUsd: 150,
    multiplier: 1.02,
    gapPct: 2,
    verdict: "premium",
    driftReason: null,
    observedAt: NOW - 60_000,
    ...overrides,
  };
}

describe("buildHoldings", () => {
  it("values verified tokens in shares, at token price and at the real price", () => {
    const holdings = buildHoldings({
      balances: [{ mint: NVDAX, amountRaw: 10_000_000_000n, decimals: 8 }],
      index,
      snapshots: new Map([[NVDAX, snapshot()]]),
      tokenInfo: new Map(),
      now: NOW,
    });
    const [p] = holdings.positions;
    expect(p.shares).toBeCloseTo(102, 10);
    expect(p.valueUsd).toBeCloseTo(15_300, 8);
    expect(p.realValueUsd).toBeCloseTo(15_000, 8);
    expect(p.carriedUsd).toBeCloseTo(300, 8);
    expect(p).toMatchObject({ ticker: "NVDA", issuerName: "xStocks", verdict: "premium" });
    expect(holdings.summary).toMatchObject({ pricedCount: 1, unpricedCount: 0 });
    expect(holdings.summary.carriedUsd).toBeCloseTo(300, 8);
    expect(holdings.impostors).toEqual([]);
  });

  it("keeps drift labels and refuses a real value for implausible gaps", () => {
    const holdings = buildHoldings({
      balances: [
        { mint: NVDAX, amountRaw: 100_000_000n, decimals: 8 },
        { mint: NVDAON, amountRaw: 1_000_000_000_000_000_000n, decimals: 18 },
      ],
      index,
      snapshots: new Map([
        [NVDAX, snapshot({ multiplier: null, gapPct: -1, verdict: "drift", driftReason: "market_closed" })],
        [NVDAON, snapshot({ mint: NVDAON, multiplier: null, gapPct: 263, verdict: "drift", driftReason: "implausible_gap" })],
      ]),
      tokenInfo: new Map(),
      now: NOW,
    });
    const byMint = new Map(holdings.positions.map((p) => [p.mint, p]));
    expect(byMint.get(NVDAX)).toMatchObject({ verdict: "drift", driftReason: "market_closed" });
    expect(byMint.get(NVDAON)).toMatchObject({ valueUsd: 150, realValueUsd: null, carriedUsd: null, gapPct: null, driftReason: "implausible_gap" });
    expect(holdings.summary.valueUsd).toBeCloseTo(300, 8);
    expect(holdings.summary.comparedValueUsd).toBeCloseTo(150, 8);
  });

  it("leaves a position unpriced when its snapshot is missing or older than a day", () => {
    const holdings = buildHoldings({
      balances: [
        { mint: NVDAX, amountRaw: 100_000_000n, decimals: 8 },
        { mint: NVDAON, amountRaw: 100_000_000n, decimals: 8 },
      ],
      index,
      snapshots: new Map([[NVDAX, snapshot({ observedAt: NOW - MAX_SNAPSHOT_AGE_MS - 1 })]]),
      tokenInfo: new Map(),
      now: NOW,
    });
    expect(holdings.positions.every((p) => p.valueUsd === null && p.observedAt === null)).toBe(true);
    expect(holdings.positions[0].shares).toBe(1);
    expect(holdings.summary).toMatchObject({ valueUsd: 0, pricedCount: 0, unpricedCount: 2 });
  });

  it("flags unverified lookalikes by symbol or name and ignores unrelated or verified tokens", () => {
    const holdings = buildHoldings({
      balances: [
        { mint: FAKE, amountRaw: 5_000_000n, decimals: 6 },
        { mint: FAKE_BY_NAME, amountRaw: 1_000_000n, decimals: 6 },
        { mint: USDC, amountRaw: 1_000_000n, decimals: 6 },
        { mint: "Verified1111111111111111111111111111111111", amountRaw: 1n, decimals: 0 },
      ],
      index,
      snapshots: new Map(),
      tokenInfo: new Map([
        [FAKE, { symbol: "NVDAx.", name: "Totally real", isVerified: false }],
        [FAKE_BY_NAME, { symbol: "NV", name: "NVIDIA xStock", isVerified: false }],
        [USDC, { symbol: "USDC", name: "USD Coin", isVerified: true }],
        ["Verified1111111111111111111111111111111111", { symbol: "NVDAX", name: "NVIDIA xStock", isVerified: true }],
      ]),
      now: NOW,
    });
    expect(holdings.positions).toEqual([]);
    expect(holdings.impostors).toHaveLength(2);
    expect(holdings.impostors[0]).toMatchObject({ mint: FAKE, amount: 5, matchedBy: "symbol", lookalikeOf: [{ mint: NVDAX, ticker: "NVDA" }] });
    expect(holdings.impostors[1]).toMatchObject({ mint: FAKE_BY_NAME, matchedBy: "name", lookalikeOf: [{ mint: NVDAX }] });
  });

  it("skips empty balances and lists only unknown mints for lookup", () => {
    const balances = [
      { mint: NVDAX, amountRaw: 0n, decimals: 8 },
      { mint: FAKE, amountRaw: 1n, decimals: 6 },
      { mint: USDC, amountRaw: 1n, decimals: 6 },
    ];
    expect(buildHoldings({ balances, index, snapshots: new Map(), tokenInfo: new Map(), now: NOW }).positions).toEqual([]);
    expect(unknownMints(balances, index, 1)).toEqual([FAKE]);
  });
});

describe("normalizeLabel", () => {
  it("ignores case and punctuation", () => {
    expect(normalizeLabel("NVDAx.")).toBe("NVDAX");
    expect(normalizeLabel("nvidia-xstock")).toBe(normalizeLabel("NVIDIA xStock"));
  });
});
