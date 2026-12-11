import { connection } from "next/server";
import { loadWeekendSignal } from "@/lib/queries/load-weekend";
import { CARD_CONTENT_TYPE, CARD_SIZE, fallbackCard, renderCard } from "@/lib/share/card";
import { weekendCard } from "@/lib/share/content";

export const alt = "Weekend Signal scorecard: weekend token moves versus the Monday open";
export const size = CARD_SIZE;
export const contentType = CARD_CONTENT_TYPE;

export default async function Image() {
  await connection();
  const load = await loadWeekendSignal();
  if (load.status !== "ok") return fallbackCard("Weekend Signal");
  return renderCard(weekendCard(load.weekends.find((weekend) => weekend.phase === "scored"), load.now));
}
