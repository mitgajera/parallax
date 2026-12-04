import type { Asset, TokenListing } from "@/lib/domain/types";

export interface TradeListing {
  rwaId: string;
  assetName: string;
  ticker: string;
  assetClass: Asset["assetClass"];
  token: TokenListing;
}

const MAX_MINT_LENGTH = 64;

export function findTradeListing(registry: readonly Asset[], mint: string): TradeListing | null {
  if (mint.length === 0 || mint.length > MAX_MINT_LENGTH) return null;
  for (const asset of registry) {
    const token = asset.tokens.find((candidate) => candidate.mint === mint);
    if (token) return { rwaId: asset.rwaId, assetName: asset.name, ticker: asset.ticker, assetClass: asset.assetClass, token };
  }
  return null;
}
