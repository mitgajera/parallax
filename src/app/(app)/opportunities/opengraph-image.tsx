import { connection } from "next/server";
import { loadOpportunities } from "@/lib/queries/load-opportunities";
import { loadMarketSessions } from "@/lib/queries/session";
import { CARD_CONTENT_TYPE, CARD_SIZE, cardFrom } from "@/lib/share/card";
import { FEATURES, featureCard, opportunitiesCard } from "@/lib/share/content";

export const alt = "Parallax Opportunities: tokenized stock gaps netted for fees and slippage";
export const size = CARD_SIZE;
export const contentType = CARD_CONTENT_TYPE;

export default async function Image() {
  await connection();
  return cardFrom(async () => {
    const [load, sessions] = await Promise.all([loadOpportunities(), loadMarketSessions()]);
    if (load.status !== "ok" || !sessions) return null;
    return opportunitiesCard({ rows: load.rows, marketOpen: sessions.equities.session === "open" }, load.now);
  }, featureCard(FEATURES.opportunities));
}
