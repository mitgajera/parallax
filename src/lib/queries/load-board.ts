import { sql } from "@/lib/db/client";
import { getBoardRows, type BoardRow } from "@/lib/queries/board";
import { getFeaturedTrace, type PriceTrace } from "@/lib/queries/trace";

export type BoardLoad = { status: "ok"; rows: BoardRow[]; now: number } | { status: "error"; now: number };

export async function loadBoard(): Promise<BoardLoad> {
  const now = Date.now();
  try {
    return { status: "ok", rows: await getBoardRows(sql(), now), now };
  } catch {
    return { status: "error", now };
  }
}

export async function loadFeaturedTrace(): Promise<PriceTrace | null> {
  try {
    return await getFeaturedTrace(sql(), Date.now());
  } catch {
    return null;
  }
}
