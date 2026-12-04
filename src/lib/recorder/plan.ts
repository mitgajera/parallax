import type { Asset, TokenListing } from "@/lib/domain/types";
import type { StoredReference } from "@/lib/db/repo";

export const LIQUID_THRESHOLD_USD = 25_000;
export const LIQUID_SLICES = 5;
export const ILLIQUID_SLICES = 60;
export const OPEN_LIQUID_REFRESH_MS = 4 * 60 * 1000;
export const OPEN_ILLIQUID_REFRESH_MS = 30 * 60 * 1000;
export const CLOSED_REFRESH_MS = 60 * 60 * 1000;
export const REFERENCE_MISS_TTL_MS = 24 * 60 * 60 * 1000;
export const METAL_SYMBOLS = new Set(["XAU", "XAG"]);

export interface TrackedToken {
  asset: Asset;
  token: TokenListing;
}

export interface PriceChange {
  price: number;
  changedAt: number;
}

export function trackedTokens(assets: Asset[]): TrackedToken[] {
  return assets
    .flatMap((asset) => asset.tokens.map((token) => ({ asset, token })))
    .sort((a, b) => a.token.mint.localeCompare(b.token.mint));
}

export function isLiquid(liquidity: Record<string, number>, mint: string): boolean {
  return (liquidity[mint] ?? 0) >= LIQUID_THRESHOLD_USD;
}

export function selectForRun(tokens: TrackedToken[], liquidity: Record<string, number>, runIndex: number): TrackedToken[] {
  const liquid = tokens.filter(({ token }) => isLiquid(liquidity, token.mint));
  const illiquid = tokens.filter(({ token }) => !isLiquid(liquidity, token.mint));
  const liquidSlice = runIndex % LIQUID_SLICES;
  const illiquidSlice = runIndex % ILLIQUID_SLICES;
  return [
    ...liquid.filter((_, i) => i % LIQUID_SLICES === liquidSlice),
    ...illiquid.filter((_, i) => i % ILLIQUID_SLICES === illiquidSlice),
  ];
}

export function isUsEquitySymbol(symbol: string | null): symbol is string {
  return symbol !== null && /^[A-Z]{1,5}(\.[A-Z])?$/.test(symbol);
}

export function needsRefresh(stored: StoredReference | undefined, now: number, marketOpen: boolean, liquid: boolean): boolean {
  if (!stored) return true;
  const maxAge = !marketOpen ? CLOSED_REFRESH_MS : liquid ? OPEN_LIQUID_REFRESH_MS : OPEN_ILLIQUID_REFRESH_MS;
  return now - stored.fetchedAt >= maxAge;
}

export function recentlyMissed(misses: Record<string, number>, symbol: string, now: number): boolean {
  const missedAt = misses[symbol];
  return missedAt !== undefined && now - missedAt < REFERENCE_MISS_TTL_MS;
}

export function updatePriceChange(previous: PriceChange | undefined, price: number, now: number): PriceChange {
  if (previous && previous.price === price) return previous;
  return { price, changedAt: now };
}
