import { describe, expect, it } from "vitest";
import { quoteToUsd } from "./normalize";

describe("quoteToUsd", () => {
  it("converts a stablecoin amount to true USD", () => {
    expect(quoteToUsd(153.43, 0.9996)).toBeCloseTo(153.368628, 9);
    expect(quoteToUsd(100, 1)).toBe(100);
    expect(quoteToUsd(0, 0.9996)).toBe(0);
  });

  it("rejects non-finite input and non-positive stablecoin prices", () => {
    expect(() => quoteToUsd(Number.NaN, 1)).toThrow(RangeError);
    expect(() => quoteToUsd(Number.POSITIVE_INFINITY, 1)).toThrow(RangeError);
    expect(() => quoteToUsd(1, 0)).toThrow(RangeError);
    expect(() => quoteToUsd(1, -0.5)).toThrow(RangeError);
    expect(() => quoteToUsd(1, Number.NaN)).toThrow(RangeError);
  });
});
