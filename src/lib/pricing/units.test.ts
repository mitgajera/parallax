import { describe, expect, it } from "vitest";
import { activeMultiplier, rawToUiAmount } from "./units";

describe("activeMultiplier", () => {
  const multiplier = { current: 1.0017, next: 1.0028, nextEffectiveAt: 1_000 };

  it("returns 1 when the token has no multiplier", () => {
    expect(activeMultiplier(null, 5_000)).toBe(1);
  });

  it("uses the current multiplier before the next one takes effect", () => {
    expect(activeMultiplier(multiplier, 999)).toBe(1.0017);
  });

  it("switches to the next multiplier at the effective time", () => {
    expect(activeMultiplier(multiplier, 1_000)).toBe(1.0028);
    expect(activeMultiplier(multiplier, 2_000)).toBe(1.0028);
  });

  it("rejects zero, negative or non-finite multipliers", () => {
    expect(() => activeMultiplier({ current: 0, next: null, nextEffectiveAt: null }, 1)).toThrow(RangeError);
    expect(() => activeMultiplier({ current: 1, next: Number.NaN, nextEffectiveAt: 0 }, 1)).toThrow(RangeError);
    expect(() => rawToUiAmount("1", 0, -1)).toThrow(RangeError);
    expect(() => rawToUiAmount("1", 0, Number.POSITIVE_INFINITY)).toThrow(RangeError);
  });

  it("keeps the current multiplier when no change is scheduled", () => {
    expect(activeMultiplier({ current: 1.01, next: null, nextEffectiveAt: null }, 9_999)).toBe(1.01);
  });
});

describe("rawToUiAmount", () => {
  it("converts raw base units using decimals", () => {
    expect(rawToUiAmount("64889070", 8)).toBeCloseTo(0.6488907, 10);
    expect(rawToUiAmount(100_000_000n, 6)).toBe(100);
  });

  it("applies the scaled UI multiplier", () => {
    expect(rawToUiAmount("100000000", 8, 1.0028)).toBeCloseTo(1.0028, 12);
  });

  it("keeps precision for amounts above the safe integer range", () => {
    expect(rawToUiAmount("123456789012345678901", 18)).toBeCloseTo(123.456789012345678901, 9);
  });

  it("handles zero decimals and zero amounts", () => {
    expect(rawToUiAmount("42", 0)).toBe(42);
    expect(rawToUiAmount("0", 8, 1.5)).toBe(0);
  });

  it("rejects invalid input", () => {
    expect(() => rawToUiAmount("-1", 6)).toThrow(RangeError);
    expect(() => rawToUiAmount("1", -1)).toThrow(RangeError);
    expect(() => rawToUiAmount("1", 1.5)).toThrow(RangeError);
    expect(() => rawToUiAmount("abc", 6)).toThrow();
  });
});
