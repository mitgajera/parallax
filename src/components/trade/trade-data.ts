import type { Asset } from "@/lib/domain/types";
import type { AssetTokenView } from "@/lib/queries/asset";

export interface TradeToken {
  mint: string;
  symbol: string;
  issuerName: string;
  latest: AssetTokenView["latest"];
}

export function tradeTokens(asset: Asset | undefined, loaded: AssetTokenView[] | null): TradeToken[] {
  if (!asset) return [];
  const byMint = new Map((loaded ?? []).map((token) => [token.mint, token.latest]));
  return asset.tokens
    .map((token) => ({ mint: token.mint, symbol: token.symbol, issuerName: token.issuerName, latest: byMint.get(token.mint) ?? null }))
    .sort((a, b) => (b.latest?.liquidityUsd ?? -1) - (a.latest?.liquidityUsd ?? -1));
}
