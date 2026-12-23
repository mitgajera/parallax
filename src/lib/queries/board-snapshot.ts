import { unstable_cache } from "next/cache";
import { cache } from "react";
import { sql } from "@/lib/db/client";
import { getState } from "@/lib/db/repo";
import type { MarketHoliday } from "@/lib/domain/types";
import type { Sql } from "@/lib/db/client";
import { type BoardTokenMeta, getBoardTokenMeta, getLatestBoardRows, type BoardRow } from "@/lib/queries/board";

export interface BoardSnapshot {
  rows: BoardRow[];
  holidays: MarketHoliday[];
  fetchedAt: number;
}

// Only raw rows and the holiday list are cached, never verdicts or sessions: callers derive
// those at request time, so a copy served during a database outage ages into drift under
// the normal freshness rules instead of claiming a gap is still tradable. Next keeps the
// last successful value when a revalidation throws, which is what makes this a fallback.
// One shared read every 60 seconds (the recorder writes once a minute) also keeps database egress flat however many tabs poll.
export const BOARD_SNAPSHOT_REVALIDATE_SECONDS = 60;
const MAX_SERVED_AGE_MS = 90_000;
const DIRECT_READ_TIMEOUT_MS = 4_000;

const TOKEN_META_TTL_MS = 60 * 60 * 1000;
let tokenMeta: { at: number; rows: BoardTokenMeta[] } | null = null;

async function cachedTokenMeta(db: Sql): Promise<BoardTokenMeta[]> {
  if (tokenMeta && Date.now() - tokenMeta.at < TOKEN_META_TTL_MS) return tokenMeta.rows;
  const rows = await getBoardTokenMeta(db);
  tokenMeta = { at: Date.now(), rows };
  return rows;
}

async function readBoardSnapshot(): Promise<BoardSnapshot> {
  const db = sql();
  const fetchedAt = Date.now();
  const [rows, holidays] = await Promise.all([
    getLatestBoardRows(db, fetchedAt, cachedTokenMeta),
    getState<{ holidays: MarketHoliday[] }>(db, "holidays"),
  ]);
  return { rows, holidays: holidays?.holidays ?? [], fetchedAt };
}

const cachedBoardSnapshot = unstable_cache(readBoardSnapshot, ["board-snapshot-v2"], {
  revalidate: BOARD_SNAPSHOT_REVALIDATE_SECONDS,
});

function timeout(ms: number): Promise<never> {
  return new Promise((_, reject) => setTimeout(() => reject(new Error("board read timed out")), ms));
}

// Next serves an expired entry immediately and refreshes it in the background, so after a
// quiet spell the first visitor would see minutes-old prices. When the copy is too old,
// read the database directly and fall back to the copy only if that read fails.
export const getBoardSnapshot = cache(async (): Promise<BoardSnapshot> => {
  const snapshot = await cachedBoardSnapshot();
  if (Date.now() - snapshot.fetchedAt <= MAX_SERVED_AGE_MS) return snapshot;
  try {
    return await Promise.race([readBoardSnapshot(), timeout(DIRECT_READ_TIMEOUT_MS)]);
  } catch {
    return snapshot;
  }
});

export function newestObservedAt(rows: BoardRow[]): number | null {
  let newest: number | null = null;
  for (const row of rows) if (newest === null || row.observedAt > newest) newest = row.observedAt;
  return newest;
}
