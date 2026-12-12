import { connection } from "next/server";
import { findTradeListing } from "@/components/trade/registry-lookup";
import registry from "@/data/registry.json";
import type { Asset } from "@/lib/domain/types";
import { loadAssetPage } from "@/lib/queries/load-asset";
import { CARD_CONTENT_TYPE, CARD_SIZE, cardFrom } from "@/lib/share/card";
import { FEATURES, featureCard, tradeCard } from "@/lib/share/content";
import { imageForMint } from "@/lib/token-images";

export const alt = "Trade a tokenized stock on Solana with Parallax, priced against the real share";
export const size = CARD_SIZE;
export const contentType = CARD_CONTENT_TYPE;

export default async function Image({ params }: { params: Promise<{ mint: string }> }) {
  const { mint } = await params;
  await connection();
  const now = Date.now();
  const listing = findTradeListing(registry as Asset[], mint);
  if (!listing) return cardFrom(async () => null, featureCard(FEATURES.trade));
  const info = { symbol: listing.token.symbol, issuerName: listing.token.issuerName, assetName: listing.assetName, ticker: listing.ticker, image: imageForMint(mint) };
  return cardFrom(async () => {
    const result = await loadAssetPage(listing.rwaId);
    const token = result.status === "ok" ? (result.data.tokens.find((candidate) => candidate.mint === mint) ?? null) : null;
    return tradeCard(info, token, now);
  }, tradeCard(info, null, now));
}
