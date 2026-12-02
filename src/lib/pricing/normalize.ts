export function quoteToUsd(amountInQuote: number, quoteUsdPrice: number): number {
  if (!Number.isFinite(amountInQuote)) throw new RangeError(`Invalid amount: ${amountInQuote}`);
  if (!Number.isFinite(quoteUsdPrice) || quoteUsdPrice <= 0) {
    throw new RangeError(`Invalid quote currency USD price: ${quoteUsdPrice}`);
  }
  return amountInQuote * quoteUsdPrice;
}
