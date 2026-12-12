import { sql } from "@/lib/db/client";
import { liveVerdict } from "@/lib/live-verdict";
import { getLatestBoardRows, type BoardRow } from "@/lib/queries/board";
import { getMarketSessions } from "@/lib/queries/session";

export type BoardLoad = { status: "ok"; rows: BoardRow[]; now: number } | { status: "error"; now: number };

export async function loadBoard(): Promise<BoardLoad> {
  const now = Date.now();
  try {
    const db = sql();
    const [rows, sessions] = await Promise.all([getLatestBoardRows(db, now), getMarketSessions(db, now).catch(() => null)]);
    return { status: "ok", rows: rows.map((row) => liveVerdict(row, row.assetClass, sessions, now)), now };
  } catch {
    return { status: "error", now };
  }
}
