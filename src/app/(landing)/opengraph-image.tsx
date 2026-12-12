import { connection } from "next/server";
import { CARD_CONTENT_TYPE, CARD_SIZE, cardFrom } from "@/lib/share/card";
import { brandCard } from "@/lib/share/content";
import { loadBoardSummary } from "@/lib/share/data";

export const alt = "Parallax: every tokenized stock on Solana, priced against the real share";
export const size = CARD_SIZE;
export const contentType = CARD_CONTENT_TYPE;

export default async function Image() {
  await connection();
  const now = Date.now();
  return cardFrom(async () => {
    const board = await loadBoardSummary(now);
    return board ? brandCard(board, now) : null;
  }, brandCard(null, now));
}
