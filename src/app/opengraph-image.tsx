import { CARD_CONTENT_TYPE, CARD_SIZE, fallbackCard } from "@/lib/share/card";

export const alt = "Parallax: see the gap between tokenized and real";
export const size = CARD_SIZE;
export const contentType = CARD_CONTENT_TYPE;

export default function Image() {
  return fallbackCard("Tokenized stocks on Solana");
}
