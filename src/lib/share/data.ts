import { liquidRows, type LandingRow } from "@/lib/landing/model";
import { liveVerdict } from "@/lib/live-verdict";
import { getBoardSnapshot, newestObservedAt } from "@/lib/queries/board-snapshot";
import { sessionsAt } from "@/lib/queries/session";

export interface BoardSummary {
  rows: LandingRow[];
  marketOpen: boolean;
  companies: number;
  tokens: number;
  issuers: number;
  recordedAt: number | null;
}

export async function loadBoardSummary(now: number): Promise<BoardSummary | null> {
  try {
    const snapshot = await getBoardSnapshot();
    const board = snapshot.rows;
    const sessions = sessionsAt(snapshot.holidays, now);
    const recordedAt = newestObservedAt(board);
    if (board.length === 0) return null;
    return {
      rows: liquidRows(board.map((row) => liveVerdict(row, row.assetClass, sessions, now))),
      marketOpen: sessions.equities.session === "open",
      companies: new Set(board.map((row) => row.rwaId)).size,
      tokens: board.length,
      issuers: new Set(board.map((row) => row.issuerName)).size,
      recordedAt,
    };
  } catch {
    return null;
  }
}
