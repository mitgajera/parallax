import { describe, expect, it } from "vitest";
import { exchangeRatesSchema } from "./client";
import { metalReferences } from "./rates";
import { fixture } from "./test-utils";

const rates = exchangeRatesSchema.parse(fixture("exchange-rates.json"));

describe("metalReferences", () => {
  it("converts BTC-denominated rates to USD per troy ounce", () => {
    const { XAU, XAG } = metalReferences(rates, 1_796_200_000_000);
    expect(XAU.price).toBeCloseTo(59775.894 / 16.487, 6);
    expect(XAG.price).toBeCloseTo(59775.894 / 1366.744, 6);
    expect(XAU).toMatchObject({
      symbol: "XAU",
      open: null,
      previousClose: null,
      observedAt: 1_796_200_000_000,
      source: "coingecko_rates",
    });
    expect(XAG.symbol).toBe("XAG");
  });

  it("throws when a rate is missing or not positive", () => {
    const withoutGold = Object.fromEntries(Object.entries(rates.rates).filter(([key]) => key !== "xau"));
    expect(() => metalReferences({ rates: withoutGold }, 0)).toThrow(/xau/);
    expect(() => metalReferences({ rates: { ...rates.rates, usd: { ...rates.rates.usd, value: 0 } } }, 0)).toThrow(/usd/);
  });
});
