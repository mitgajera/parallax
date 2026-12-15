import { liveVerdict } from "@/lib/live-verdict";
import type { BoardRow } from "@/lib/queries/board";
import { getBoardSnapshot, newestObservedAt } from "@/lib/queries/board-snapshot";
import { sessionsAt } from "@/lib/queries/session";

export type BoardLoad = { status: "ok"; rows: BoardRow[]; now: number; dataAt: number | null } | { status: "error"; now: number };

export async function loadBoard(): Promise<BoardLoad> {
  const now = Date.now();
  try {
    const snapshot = await getBoardSnapshot();
    let sessions: ReturnType<typeof sessionsAt> | null = null;
    try {
      sessions = sessionsAt(snapshot.holidays, now);
    } catch (error) {
      console.error("session calendar failed", error instanceof Error ? error.message : error);
    }
    return {
      status: "ok",
      rows: snapshot.rows.map((row) => liveVerdict(row, row.assetClass, sessions, now)),
      now,
      dataAt: newestObservedAt(snapshot.rows),
    };
  } catch (error) {
    console.error("board load failed", error instanceof Error ? error.message : error);
    return { status: "error", now };
  }
}
