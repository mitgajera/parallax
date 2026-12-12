import { connection } from "next/server";
import { loadWeekendSignal } from "@/lib/queries/load-weekend";
import { CARD_CONTENT_TYPE, CARD_SIZE, cardFrom } from "@/lib/share/card";
import { FEATURES, featureCard, weekendCard } from "@/lib/share/content";

export const alt = "Weekend Signal scorecard: weekend token moves versus the Monday open";
export const size = CARD_SIZE;
export const contentType = CARD_CONTENT_TYPE;

export default async function Image() {
  await connection();
  return cardFrom(async () => {
    const load = await loadWeekendSignal();
    if (load.status !== "ok") return null;
    return weekendCard(load.weekends.find((weekend) => weekend.phase === "scored" && weekend.summary.scored > 0), load.now);
  }, featureCard(FEATURES.weekend));
}
