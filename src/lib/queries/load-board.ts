import { sql } from "@/lib/db/client";
import { getBoardRows, type BoardRow } from "@/lib/queries/board";

export type BoardLoad = { status: "ok"; rows: BoardRow[]; now: number } | { status: "error"; now: number };

export async function loadBoard(): Promise<BoardLoad> {
  const now = Date.now();
  try {
    return { status: "ok", rows: await getBoardRows(sql(), now), now };
  } catch {
    return { status: "error", now };
  }
}
