import { CARD_CONTENT_TYPE, CARD_SIZE } from "@/lib/share/card";
import { renderHomeCard } from "@/lib/share/home-card";

export const alt = "Parallax: the ultimate terminal for stocks on Solana";
export const size = CARD_SIZE;
export const contentType = CARD_CONTENT_TYPE;

export default function Image() {
  return renderHomeCard();
}
