import { connection } from "next/server";
import { loadRadar } from "@/lib/queries/load-radar";
import { CARD_CONTENT_TYPE, CARD_SIZE, fallbackCard, renderCard } from "@/lib/share/card";
import { radarCard } from "@/lib/share/content";

export const alt = "Liquidation Radar: Kamino loans backed by tokenized stocks at risk from a lower open";
export const size = CARD_SIZE;
export const contentType = CARD_CONTENT_TYPE;

export default async function Image() {
  await connection();
  const load = await loadRadar();
  if (load.status !== "ok") return fallbackCard("Liquidation Radar");
  const pick = (drop: number) => {
    const point = load.curve[drop];
    return point ? { debtUsd: point.debtUsd, loans: point.loans } : null;
  };
  return renderCard(
    radarCard({ debtUsd: load.debtUsd, stockCollateralUsd: load.stockCollateralUsd, loans: load.loans, atTenPct: pick(10), atTwentyPct: pick(20) }, load.now),
  );
}
