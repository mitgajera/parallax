import { activeMultiplier } from "@/lib/pricing/units";
import { ONCHAIN_PRICE_BATCH_SIZE, type CoinGeckoClient } from "@/lib/sources/coingecko/client";
import type { PriceResult } from "@/lib/sources/jupiter/client";
import type { MintScaleReader } from "./mint-scale";

export const DEFAULT_MAX_ONCHAIN_PRICE_REQUESTS = 4;
export const MIN_ONCHAIN_RESERVE_USD = 1_000;
// Coingecko reports total pool reserves, not executable depth; capping keeps these tokens out of the liquid tier.
export const MAX_ONCHAIN_LIQUIDITY_USD = 24_999;

export interface OnchainFallbackDeps {
  coingecko: Partial<Pick<CoinGeckoClient, "getOnchainTokenPrices">>;
  mintScales: () => MintScaleReader;
  maxRequests?: number;
}

function errorName(error: unknown): string {
  return error instanceof Error ? error.name : "unknown";
}

// Coingecko onchain prices may quote either the raw or the UI-scaled token, so a price is only
// taken as per-share when the mint is verified to have no scaled UI multiplier or an active one of exactly 1.
export async function fillFromCoinGecko(
  deps: OnchainFallbackDeps,
  mints: string[],
  prices: Map<string, PriceResult>,
  now: number,
): Promise<number> {
  const getPrices = deps.coingecko.getOnchainTokenPrices;
  if (!getPrices) return 0;
  const limit = Math.max(0, deps.maxRequests ?? DEFAULT_MAX_ONCHAIN_PRICE_REQUESTS) * ONCHAIN_PRICE_BATCH_SIZE;
  const unpriced = [...new Set(mints)].filter((mint) => !prices.has(mint)).slice(0, limit);
  if (unpriced.length === 0) return 0;

  let quotes;
  try {
    const all = await getPrices(unpriced);
    quotes = new Map([...all].filter(([, quote]) => quote.reserveUsd >= MIN_ONCHAIN_RESERVE_USD));
  } catch (error) {
    console.error("coingecko onchain fallback failed:", { name: errorName(error) });
    return 0;
  }
  if (quotes.size === 0) return 0;

  let scales;
  try {
    scales = await deps.mintScales()([...quotes.keys()]);
  } catch (error) {
    console.error("mint scale read failed:", { name: errorName(error) });
    return 0;
  }

  let filled = 0;
  for (const [mint, quote] of quotes) {
    const scale = scales.get(mint);
    if (!scale || prices.has(mint)) continue;
    let multiplier: number;
    try {
      multiplier = activeMultiplier(scale.multiplier, now);
    } catch {
      continue;
    }
    if (multiplier !== 1) continue;
    prices.set(mint, {
      token: {
        mint,
        pricePerShareUsd: quote.priceUsd,
        multiplier: scale.multiplier,
        decimals: scale.decimals,
        liquidityUsd: Math.min(quote.reserveUsd, MAX_ONCHAIN_LIQUIDITY_USD),
        observedAt: now,
        source: "coingecko",
      },
      stockReference: null,
    });
    filled++;
  }
  return filled;
}
