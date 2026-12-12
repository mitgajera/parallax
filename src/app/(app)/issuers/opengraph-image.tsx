import { connection } from "next/server";
import { loadIssuerTracking } from "@/lib/queries/load-issuers";
import { CARD_CONTENT_TYPE, CARD_SIZE, cardFrom } from "@/lib/share/card";
import { FEATURES, featureCard, issuersCard } from "@/lib/share/content";

export const alt = "Issuer Tracking Score: which tokenized stock issuers track the real price best";
export const size = CARD_SIZE;
export const contentType = CARD_CONTENT_TYPE;

export default async function Image() {
  await connection();
  const now = Date.now();
  return cardFrom(async () => {
    const load = await loadIssuerTracking(now);
    return load.status === "ok" ? issuersCard(load.issuers, now) : null;
  }, featureCard(FEATURES.issuers));
}
