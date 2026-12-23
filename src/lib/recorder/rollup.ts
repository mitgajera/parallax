import type { Sql } from "@/lib/db/client";
import { getState, setState } from "@/lib/db/repo";

export const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;
// Every hour is kept for the 30 day gap chart; after that one summary per token and day is enough for daily candles.
export const HOURLY_RETENTION_MS = 35 * DAY_MS;
export const DAILY_RETENTION_MS = 91 * DAY_MS;
const CATCH_UP_MS = DAY_MS;
// Recent hours are rebuilt on every run so late rows still land in their hour.
const REBUILD_HOURS = 3;

export function hourStart(t: number): number {
  return Math.floor(t / HOUR_MS) * HOUR_MS;
}

// Rebuilds the summary of every hour in [from, to) from raw snapshots; hours are replaced whole, so reruns are safe.
// Returns null when another run holds the rollup lock.
export async function rollupHours(db: Sql, from: number, to: number): Promise<number | null> {
  const start = new Date(hourStart(from));
  const end = new Date(hourStart(to));
  if (start >= end) return 0;
  return db.begin(async (tx) => {
    const [lock] = await tx<{ ok: boolean }[]>`SELECT pg_try_advisory_xact_lock(hashtext('snapshot_rollup')) AS ok`;
    if (!lock.ok) return null;
    await tx`DELETE FROM snapshot_hourly WHERE hour >= ${start} AND hour < ${end}`;
    const result = await tx`
      INSERT INTO snapshot_hourly (mint, hour, session, rwa_id, first_at, last_at, last_multiplier, last_reference_price, gap_n, gap_sum, gap_last_at)
      SELECT
        mint,
        date_trunc('hour', observed_at) AS hour,
        session,
        (array_agg(rwa_id ORDER BY observed_at DESC, id DESC))[1],
        min(observed_at),
        max(observed_at),
        (array_agg(multiplier ORDER BY observed_at DESC, id DESC))[1],
        (array_agg(reference_price ORDER BY observed_at DESC, id DESC))[1],
        count(*) FILTER (WHERE gap_pct IS NOT NULL AND drift_reason IS DISTINCT FROM 'implausible_gap'),
        coalesce(sum(gap_pct) FILTER (WHERE gap_pct IS NOT NULL AND drift_reason IS DISTINCT FROM 'implausible_gap'), 0),
        max(observed_at) FILTER (WHERE gap_pct IS NOT NULL AND drift_reason IS DISTINCT FROM 'implausible_gap')
      FROM snapshots
      WHERE observed_at >= ${start} AND observed_at < ${end}
      GROUP BY mint, date_trunc('hour', observed_at), session`;
    return result.count;
  });
}

// The first hour not yet summarised: readers take raw snapshots from here on.
export async function rolledUntil(db: Sql): Promise<number | null> {
  const [row] = await db<{ until: Date | null }[]>`SELECT max(hour) + interval '1 hour' AS until FROM snapshot_hourly`;
  return row?.until ? row.until.getTime() : null;
}

// Summarises complete hours since the last run, a day at a time, then thins and drops old summaries.
export async function rollupIfDue(db: Sql, now: number): Promise<{ from: number; to: number; rows: number } | null> {
  const current = hourStart(now);
  const done = await getState<{ until: number }>(db, "rolled_until");
  let from: number;
  if (done) {
    if (done.until >= current) return null;
    from = done.until - REBUILD_HOURS * HOUR_MS;
  } else {
    const [row] = await db<{ first: Date | null }[]>`SELECT min(observed_at) AS first FROM snapshots`;
    if (!row?.first) return null;
    from = Math.max(hourStart(row.first.getTime()), hourStart(now - HOURLY_RETENTION_MS));
  }
  const to = Math.min(current, hourStart(from + REBUILD_HOURS * HOUR_MS + CATCH_UP_MS));
  const rows = await rollupHours(db, from, to);
  if (rows === null) return null;
  await thinSummaries(db, now);
  await setState(db, "rolled_until", { until: to });
  return { from, to, rows };
}

// Past the hourly window only the last summary of each token's UTC day is kept, which is what daily candles read.
async function thinSummaries(db: Sql, now: number): Promise<void> {
  const hourlyCutoff = new Date(now - HOURLY_RETENTION_MS);
  await db`
    DELETE FROM snapshot_hourly h
    WHERE h.hour < ${hourlyCutoff} AND h.hour >= ${new Date(now - HOURLY_RETENTION_MS - 2 * DAY_MS)}
      AND EXISTS (
        SELECT 1 FROM snapshot_hourly later
        WHERE later.mint = h.mint AND date_trunc('day', later.hour, 'UTC') = date_trunc('day', h.hour, 'UTC')
          AND (later.last_at, later.session) > (h.last_at, h.session)
      )`;
  await db`DELETE FROM snapshot_hourly WHERE hour < ${new Date(now - DAILY_RETENTION_MS)}`;
}
