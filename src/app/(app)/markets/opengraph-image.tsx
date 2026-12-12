import { connection } from "next/server";
import { CARD_CONTENT_TYPE, CARD_SIZE, cardFrom } from "@/lib/share/card";
import { FEATURES, featureCard, marketsCard } from "@/lib/share/content";
import { loadBoardSummary } from "@/lib/share/data";

export const alt = "Parallax Markets: every tokenized stock on Solana against its real price";
export const size = CARD_SIZE;
export const contentType = CARD_CONTENT_TYPE;

export default async function Image() {
  await connection();
  const now = Date.now();
  return cardFrom(async () => {
    const board = await loadBoardSummary(now);
    return board ? marketsCard(board, board.recordedAt ?? now) : null;
  }, featureCard(FEATURES.markets));
}
