import type { ReferenceQuote } from "@/lib/domain/types";
import type { ExchangeRates } from "./client";

function rateValue(rates: ExchangeRates, key: string): number {
  const value = rates.rates[key]?.value;
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) {
    throw new Error(`Exchange rate "${key}" is missing or invalid`);
  }
  return value;
}

export function metalReferences(
  rates: ExchangeRates,
  observedAt: number,
): { XAU: ReferenceQuote; XAG: ReferenceQuote } {
  const usd = rateValue(rates, "usd");
  const quote = (symbol: "XAU" | "XAG"): ReferenceQuote => ({
    symbol,
    price: usd / rateValue(rates, symbol.toLowerCase()),
    open: null,
    previousClose: null,
    observedAt,
    source: "coingecko_rates",
  });
  return { XAU: quote("XAU"), XAG: quote("XAG") };
}
