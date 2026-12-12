import { connection } from "next/server";
import { loadRadar } from "@/lib/queries/load-radar";
import { CARD_CONTENT_TYPE, CARD_SIZE, cardFrom } from "@/lib/share/card";
import { FEATURES, featureCard, radarCard } from "@/lib/share/content";

export const alt = "Liquidation Radar: Kamino loans backed by tokenized stocks at risk from a lower open";
export const size = CARD_SIZE;
export const contentType = CARD_CONTENT_TYPE;
const RADAR_TIMEOUT_MS = 8000;

export default async function Image() {
  await connection();
  return cardFrom(async () => {
    const load = await loadRadar();
    if (load.status !== "ok" || load.loans === 0) return null;
    const pick = (drop: number) => {
      const point = load.curve.find((entry) => entry.dropPct === drop);
      return point ? { debtUsd: point.debtUsd, loans: point.loans } : null;
    };
    return radarCard({ debtUsd: load.debtUsd, stockCollateralUsd: load.stockCollateralUsd, loans: load.loans, atTenPct: pick(10), atTwentyPct: pick(20) }, load.now);
  }, featureCard(FEATURES.radar), RADAR_TIMEOUT_MS);
}
