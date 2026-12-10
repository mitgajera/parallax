import { connection } from "next/server";
import { CARD_CONTENT_TYPE, CARD_SIZE, fallbackCard, renderCard } from "@/lib/share/card";
import { assetCard } from "@/lib/share/content";
import { loadAssetPage } from "@/lib/queries/load-asset";

export const alt = "Tokenized stock price versus the real price, from Parallax";
export const size = CARD_SIZE;
export const contentType = CARD_CONTENT_TYPE;

export default async function Image({ params }: { params: Promise<{ rwaId: string }> }) {
  const { rwaId } = await params;
  await connection();
  const result = await loadAssetPage(rwaId);
  if (result.status !== "ok") return fallbackCard("Tokenized vs real");
  return renderCard(assetCard(result.data.asset, result.data.tokens));
}
