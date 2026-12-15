import { describe, expect, it } from "vitest";
import type { Asset } from "@/lib/domain/types";
import type { StoredReference } from "@/lib/db/repo";
import {
  CLOSED_REFRESH_MS,
  ILLIQUID_SLICES,
  isUsEquitySymbol,
  LIQUID_SLICES,
  needsRefresh,
  OPEN_ILLIQUID_REFRESH_MS,
  OPEN_LIQUID_REFRESH_MS,
  recentlyMissed,
  REFERENCE_MISS_TTL_MS,
  OFF_HOURS_ILLIQUID_SLICES,
  selectForRun,
  trackedTokens,
  updatePriceChange,
} from "./plan";

function asset(i: number): Asset {
  return {
    rwaId: `asset-${i}`,
    name: `Asset ${i}`,
    ticker: `T${i}`,
    assetClass: "stock",
    referenceSymbol: `T${i}`,
    tokens: [{ coinId: `coin-${i}`, symbol: `T${i}X`, issuerId: "x", issuerName: "X", mint: `mint-${String(i).padStart(4, "0")}` }],
  };
}

const assets = Array.from({ length: 300 }, (_, i) => asset(i));
const tokens = trackedTokens(assets);
const liquidity: Record<string, number> = Object.fromEntries(tokens.slice(0, 20).map(({ token }) => [token.mint, 100_000]));

describe("selectForRun", () => {
  it("covers every liquid token once per liquid cycle and every token once per illiquid cycle", () => {
    const liquidSeen = new Map<string, number>();
    const allSeen = new Map<string, number>();
    for (let run = 0; run < ILLIQUID_SLICES; run++) {
      for (const { token } of selectForRun(tokens, liquidity, run)) {
        allSeen.set(token.mint, (allSeen.get(token.mint) ?? 0) + 1);
        if (liquidity[token.mint]) liquidSeen.set(token.mint, (liquidSeen.get(token.mint) ?? 0) + 1);
      }
    }
    expect(allSeen.size).toBe(300);
    expect([...liquidSeen.values()].every((count) => count === ILLIQUID_SLICES / LIQUID_SLICES)).toBe(true);
    expect(liquidSeen.size).toBe(20);
    const illiquidCounts = [...allSeen].filter(([mint]) => !liquidity[mint]).map(([, count]) => count);
    expect(illiquidCounts.every((count) => count === 1)).toBe(true);
  });

  it("keeps each run within four 50-mint price batches at registry scale", () => {
    const big = trackedTokens(Array.from({ length: 1434 }, (_, i) => asset(i)));
    const bigLiquidity = Object.fromEntries(big.slice(0, 105).map(({ token }) => [token.mint, 30_000]));
    for (let run = 0; run < ILLIQUID_SLICES; run++) expect(selectForRun(big, bigLiquidity, run).length).toBeLessThanOrEqual(200);
  });

  it("never skips a token when another token moves between tiers mid-cycle", () => {
    const seen = new Set<string>();
    const changing: Record<string, number> = {};
    for (let run = 0; run < ILLIQUID_SLICES; run++) {
      for (const { token } of selectForRun(tokens, changing, run)) {
        seen.add(token.mint);
        changing[token.mint] = 100_000;
      }
    }
    expect(seen.size).toBe(300);
  });

  it("is deterministic regardless of registry order", () => {
    const shuffled = trackedTokens([...assets].reverse());
    expect(selectForRun(shuffled, liquidity, 7).map((t) => t.token.mint)).toEqual(selectForRun(tokens, liquidity, 7).map((t) => t.token.mint));
  });
});

describe("isUsEquitySymbol", () => {
  it("accepts plain and class-share US tickers only", () => {
    expect(isUsEquitySymbol("NVDA")).toBe(true);
    expect(isUsEquitySymbol("BRK.B")).toBe(true);
    expect(isUsEquitySymbol("700.HK")).toBe(false);
    expect(isUsEquitySymbol("1299.HK")).toBe(false);
    expect(isUsEquitySymbol("TOOLONG")).toBe(false);
    expect(isUsEquitySymbol(null)).toBe(false);
  });
});

describe("needsRefresh", () => {
  const now = 10_000_000;
  const stored = (age: number): StoredReference => ({ symbol: "NVDA", price: 1, open: null, previousClose: null, observedAt: 0, source: "finnhub", fetchedAt: now - age });

  it("always refreshes a missing reference", () => {
    expect(needsRefresh(undefined, now, false, false)).toBe(true);
  });

  it("uses the open liquid, open illiquid and closed thresholds", () => {
    expect(needsRefresh(stored(OPEN_LIQUID_REFRESH_MS - 1), now, true, true)).toBe(false);
    expect(needsRefresh(stored(OPEN_LIQUID_REFRESH_MS), now, true, true)).toBe(true);
    expect(needsRefresh(stored(OPEN_LIQUID_REFRESH_MS), now, true, false)).toBe(false);
    expect(needsRefresh(stored(OPEN_ILLIQUID_REFRESH_MS), now, true, false)).toBe(true);
    expect(needsRefresh(stored(OPEN_ILLIQUID_REFRESH_MS), now, false, true)).toBe(false);
    expect(needsRefresh(stored(CLOSED_REFRESH_MS), now, false, true)).toBe(true);
  });
});

describe("recentlyMissed", () => {
  it("suppresses retries of a symbol with no quote for 24 hours", () => {
    expect(recentlyMissed({ X: 1_000 }, "X", 1_000 + REFERENCE_MISS_TTL_MS - 1)).toBe(true);
    expect(recentlyMissed({ X: 1_000 }, "X", 1_000 + REFERENCE_MISS_TTL_MS)).toBe(false);
    expect(recentlyMissed({}, "X", 5)).toBe(false);
  });
});

describe("updatePriceChange", () => {
  it("keeps the original change time while the price is unchanged", () => {
    const first = updatePriceChange(undefined, 153.4, 1_000);
    expect(first).toEqual({ price: 153.4, changedAt: 1_000 });
    expect(updatePriceChange(first, 153.4, 9_000)).toEqual({ price: 153.4, changedAt: 1_000 });
    expect(updatePriceChange(first, 153.5, 9_000)).toEqual({ price: 153.5, changedAt: 9_000 });
  });
});

describe("selectForRun off-hours slices", () => {
  it("covers every thin token within the off-hours slice count", () => {
    const seen = new Set<string>();
    for (let run = 0; run < OFF_HOURS_ILLIQUID_SLICES; run++) {
      for (const { token } of selectForRun(tokens, {}, run, OFF_HOURS_ILLIQUID_SLICES)) seen.add(token.mint);
    }
    expect(seen.size).toBe(tokens.length);
  });
});
