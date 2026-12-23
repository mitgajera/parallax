import type { Sql } from "@/lib/db/client";
import { getState, setState } from "@/lib/db/repo";
import type { MarketHoliday } from "@/lib/domain/types";
import { nyWallTime } from "@/lib/session/ny-time";
import { weekendClosures } from "@/lib/session/us-equity";
import { MAX_WEEKENDS, type TimeWindow, weekendSnapshotWindows } from "@/lib/weekend/windows";

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;

// Seven days covers the board and issuer windows; the extra hours bridge the gap between hourly runs.
export const RETENTION_MS = 7 * DAY_MS + 6 * HOUR_MS;
export const PRUNE_EVERY_MS = HOUR_MS;
// Padding keeps a little raw data around each window, so a shifted holiday calendar or the first-snapshot check never lands outside it.
const WINDOW_PAD_MS = HOUR_MS;
const BATCH = 20_000;
const BUDGET_MS = 20_000;

export function keptWeekendWindows(now: number, holidays: MarketHoliday[]): TimeWindow[] {
  const from = nyWallTime(now - (MAX_WEEKENDS + 2) * 7 * DAY_MS).date;
  const closures = weekendClosures(from, nyWallTime(now).date, holidays).filter((closure) => closure.closeAt <= now);
  return closures.slice(-MAX_WEEKENDS).flatMap(weekendSnapshotWindows).map(pad);
}

function pad(window: TimeWindow): TimeWindow {
  return { start: window.start - WINDOW_PAD_MS, end: window.end + WINDOW_PAD_MS };
}

// Windows of weekends already committed onchain, kept even if the holiday calendar later disagrees.
async function committedWindows(db: Sql, now: number): Promise<TimeWindow[]> {
  const rows = await db<{ close_at: Date; open_at: Date; close_date: string }[]>`
    SELECT close_at, open_at, close_date FROM weekend_commits WHERE close_at >= ${new Date(now - (MAX_WEEKENDS + 2) * 7 * DAY_MS)}`;
  return rows.flatMap((row) =>
    weekendSnapshotWindows({ closeAt: row.close_at.getTime(), openAt: row.open_at.getTime(), closeDate: row.close_date, openDate: "" }).map(pad),
  );
}

export async function pruneSnapshots(db: Sql, now: number, holidays: MarketHoliday[], rolledUntil: number, budgetMs = BUDGET_MS): Promise<number> {
  const cutoff = new Date(Math.min(now - RETENTION_MS, rolledUntil));
  const windows = [...keptWeekendWindows(now, holidays), ...(await committedWindows(db, now))];
  const starts = windows.map((window) => new Date(window.start).toISOString());
  const ends = windows.map((window) => new Date(window.end).toISOString());
  const deadline = Date.now() + budgetMs;
  let deleted = 0;
  for (;;) {
    const result = await db`
      DELETE FROM snapshots WHERE id IN (
        SELECT s.id FROM snapshots s
        WHERE s.observed_at < ${cutoff}
          AND NOT EXISTS (
            SELECT 1 FROM unnest(${starts}::timestamptz[], ${ends}::timestamptz[]) AS w(start_at, end_at)
            WHERE s.observed_at BETWEEN w.start_at AND w.end_at
          )
        LIMIT ${BATCH}
      )`;
    deleted += result.count;
    if (result.count < BATCH || Date.now() > deadline) return deleted;
  }
}

export async function pruneIfDue(db: Sql, now: number): Promise<number | null> {
  const last = await getState<{ at: number }>(db, "last_prune");
  if (last && now - last.at < PRUNE_EVERY_MS) return null;
  const holidays = (await getState<{ holidays: MarketHoliday[] }>(db, "holidays"))?.holidays;
  if (!holidays) return null;
  const rolled = await getState<{ until: number }>(db, "rolled_until");
  if (!rolled) return null;
  const deleted = await pruneSnapshots(db, now, holidays, rolled.until);
  await setState(db, "last_prune", { at: now, deleted });
  return deleted;
}
