import { describe, expect, it } from "vitest";
import { eligibility, MIN_TRACKING_LIQUIDITY_USD, MIN_TRACKING_SAMPLES, rankIssuers, roundTripCostAt, trackingScore, type TokenTracking } from "./model";

function token(overrides: Partial<TokenTracking>): TokenTracking {
  return {
    mint: "m",
    symbol: "TOKx",
    issuerId: "x",
    issuerName: "xStocks",
    rwaId: "r",
    ticker: "TOK",
    assetName: "Token",
    samples: 500,
    medianAbsGapPct: 0.1,
    p90AbsGapPct: 0.3,
    meanGapPct: -0.05,
    medianLiquidityUsd: 1_000_000,
    roundTripCostPct: 0.4,
    ...overrides,
  };
}

describe("trackingScore", () => {
  it("maps the average of typical and p90 gap to 0 to 100", () => {
    expect(trackingScore(0, 0)).toBe(100);
    expect(trackingScore(0.1, 0.3)).toBe(80);
    expect(trackingScore(0.127, 0.427)).toBe(72);
    expect(trackingScore(0.5, 1.5)).toBe(0);
    expect(trackingScore(3, 9)).toBe(0);
  });
});

describe("eligibility", () => {
  it("needs enough open-session samples and real liquidity", () => {
    expect(eligibility({ samples: MIN_TRACKING_SAMPLES, medianLiquidityUsd: MIN_TRACKING_LIQUIDITY_USD })).toBe("ranked");
    expect(eligibility({ samples: MIN_TRACKING_SAMPLES - 1, medianLiquidityUsd: 1e9 })).toBe("few_samples");
    expect(eligibility({ samples: 1000, medianLiquidityUsd: MIN_TRACKING_LIQUIDITY_USD - 1 })).toBe("thin");
    expect(eligibility({ samples: 1000, medianLiquidityUsd: null })).toBe("thin");
  });
});

describe("roundTripCostAt", () => {
  it("adds entry and exit cost at the probe size", () => {
    const ladder = [
      { sizeUsd: 100, entryCostPct: 0.1, exitCostPct: 0.1 },
      { sizeUsd: 1_000, entryCostPct: 0.25, exitCostPct: 0.2 },
    ];
    expect(roundTripCostAt(ladder)).toBeCloseTo(0.45, 10);
    expect(roundTripCostAt(ladder, 5_000)).toBeNull();
    expect(roundTripCostAt([{ sizeUsd: 1_000, entryCostPct: Number.NaN, exitCostPct: 0 }])).toBeNull();
  });
});

describe("rankIssuers", () => {
  it("scores each issuer as the mean of its ranked token scores", () => {
    const issuers = rankIssuers([
      token({ mint: "a", medianAbsGapPct: 0.1, p90AbsGapPct: 0.3, meanGapPct: -0.1, roundTripCostPct: 0.4 }),
      token({ mint: "b", medianAbsGapPct: 0.2, p90AbsGapPct: 0.5, meanGapPct: 0.1, roundTripCostPct: null, medianLiquidityUsd: 2_000_000 }),
      token({ mint: "c", medianAbsGapPct: 0.15, p90AbsGapPct: 0.4, meanGapPct: 0, roundTripCostPct: 0.6 }),
      token({ mint: "thin", medianAbsGapPct: 5, p90AbsGapPct: 9, medianLiquidityUsd: 100 }),
    ]);
    expect(issuers).toHaveLength(1);
    const [x] = issuers;
    expect(x).toMatchObject({ medianAbsGapPct: 0.15, p90AbsGapPct: 0.4, biasPct: 0, roundTripCostPct: 0.5, costCoverage: 2, rankedCount: 3, tokenCount: 4 });
    expect(x.score).toBe(Math.round((trackingScore(0.1, 0.3) + trackingScore(0.2, 0.5) + trackingScore(0.15, 0.4)) / 3));
    expect(x.score).toBe(73);
    expect(x.liquidityUsd).toBe(4_000_000);
    expect(x.tokens.map((t) => t.mint)).toEqual(["b", "a", "c", "thin"]);
    expect(x.tokens.find((t) => t.mint === "thin")).toMatchObject({ eligibility: "thin", score: null });
  });

  it("ranks by score, then puts issuers with nothing rankable last", () => {
    const issuers = rankIssuers([
      token({ mint: "x1", issuerId: "x", issuerName: "xStocks", medianAbsGapPct: 0.12, p90AbsGapPct: 0.42 }),
      token({ mint: "b1", issuerId: "b", issuerName: "Backpack", medianAbsGapPct: 0.17, p90AbsGapPct: 0.7 }),
      token({ mint: "o1", issuerId: "o", issuerName: "Ondo", medianLiquidityUsd: 125 }),
      token({ mint: "s1", issuerId: null, issuerName: "Securitize", samples: 4 }),
    ]);
    expect(issuers.map((i) => [i.issuerName, i.score])).toEqual([
      ["xStocks", 73],
      ["Backpack", 57],
      ["Ondo", null],
      ["Securitize", null],
    ]);
  });

  it("groups by issuer name even when some tokens lack an id", () => {
    const issuers = rankIssuers([token({ mint: "1", issuerId: null, issuerName: "A" }), token({ mint: "2", issuerId: "a", issuerName: "A" })]);
    expect(issuers).toHaveLength(1);
    expect(issuers[0]).toMatchObject({ issuerId: "a", trackedCount: 2 });
  });

  it("counts head-to-head wins only on stocks two or more issuers both rank", () => {
    const issuers = rankIssuers([
      token({ mint: "x-nvda", rwaId: "nvda", issuerName: "X", medianAbsGapPct: 0.1 }),
      token({ mint: "b-nvda", rwaId: "nvda", issuerName: "B", medianAbsGapPct: 0.2 }),
      token({ mint: "x-tsla", rwaId: "tsla", issuerName: "X", medianAbsGapPct: 0.3 }),
      token({ mint: "b-tsla", rwaId: "tsla", issuerName: "B", medianAbsGapPct: 0.25 }),
      token({ mint: "o-tsla", rwaId: "tsla", issuerName: "O", medianAbsGapPct: 0.01, medianLiquidityUsd: 10 }),
      token({ mint: "x-aapl", rwaId: "aapl", issuerName: "X", medianAbsGapPct: 0.05 }),
    ]);
    const byName = Object.fromEntries(issuers.map((i) => [i.issuerName, i.headToHead]));
    expect(byName).toEqual({ X: { wins: 1, contests: 2 }, B: { wins: 1, contests: 2 }, O: { wins: 0, contests: 0 } });
  });

  it("lists issuers from the catalog that have no open-market samples", () => {
    const issuers = rankIssuers([token({ issuerName: "X" })], [
      { issuerName: "X", issuerId: "x", tokenCount: 60 },
      { issuerName: "Quiet", issuerId: null, tokenCount: 3 },
    ]);
    expect(issuers.map((i) => [i.issuerName, i.tokenCount, i.samples, i.score === null])).toEqual([
      ["X", 60, 500, false],
      ["Quiet", 3, 0, true],
    ]);
  });
});
