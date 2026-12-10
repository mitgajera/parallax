import { connection } from "next/server";
import { loadIssuerTracking } from "@/lib/queries/load-issuers";
import { CARD_CONTENT_TYPE, CARD_SIZE, fallbackCard, renderCard } from "@/lib/share/card";
import { issuersCard } from "@/lib/share/content";

export const alt = "Issuer Tracking Score: which tokenized stock issuers track the real price best";
export const size = CARD_SIZE;
export const contentType = CARD_CONTENT_TYPE;

export default async function Image() {
  await connection();
  const load = await loadIssuerTracking();
  if (load.status !== "ok") return fallbackCard("Issuer Tracking Score");
  return renderCard(issuersCard(load.issuers, Date.now()));
}
