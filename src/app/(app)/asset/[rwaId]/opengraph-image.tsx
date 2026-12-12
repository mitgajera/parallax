import { connection } from "next/server";
import { chooseHeadlineToken } from "@/components/asset/asset-logic";
import { loadAssetPage } from "@/lib/queries/load-asset";
import { CARD_CONTENT_TYPE, CARD_SIZE, cardFrom } from "@/lib/share/card";
import { assetCard, FEATURES, featureCard } from "@/lib/share/content";
import { imageForAsset } from "@/lib/token-images";

export const alt = "Tokenized stock price versus the real share price, from Parallax";
export const size = CARD_SIZE;
export const contentType = CARD_CONTENT_TYPE;

export default async function Image({ params }: { params: Promise<{ rwaId: string }> }) {
  const { rwaId } = await params;
  await connection();
  return cardFrom(async () => {
    const result = await loadAssetPage(rwaId);
    if (result.status !== "ok") return null;
    const { asset, tokens, history, now } = result.data;
    return assetCard(asset, imageForAsset(asset.rwaId), tokens, chooseHeadlineToken(tokens), history, now);
  }, featureCard(FEATURES.asset));
}
