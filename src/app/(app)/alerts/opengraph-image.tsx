import { CARD_CONTENT_TYPE, CARD_SIZE, renderCard } from "@/lib/share/card";
import { FEATURES, featureCard } from "@/lib/share/content";

export const alt = `Parallax ${FEATURES.alerts.kicker}: ${FEATURES.alerts.subtitle}`;
export const size = CARD_SIZE;
export const contentType = CARD_CONTENT_TYPE;

export default function Image() {
  return renderCard(featureCard(FEATURES.alerts));
}
