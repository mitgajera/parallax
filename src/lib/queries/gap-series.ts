import { packHourly, type PackedSeries } from "@/components/board/gap-chart-geometry";
import type { Sql } from "@/lib/db/client";

export const GAP_SERIES_HOURS = 72;
const HOUR_MS = 60 * 60 * 1000;

export function seriesStart(now: number): number {
  return Math.floor((now - GAP_SERIES_HOURS * HOUR_MS) / HOUR_MS) * HOUR_MS;
}

// Hours already summarised come from snapshot_hourly, the rest from raw rows, and each
// token comes back as one row of arrays so its mint crosses the wire once, not once an hour.
export async function getHourlyGapSeries(db: Sql, now: number, mints: readonly string[] | null = null): Promise<Record<string, PackedSeries>> {
  if (mints !== null && mints.length === 0) return {};
  const from = new Date(seriesStart(now));
  const all = mints === null;
  const list = [...(mints ?? [])];
  const rows = await db<{ mint: string; hours: number[]; gaps: number[]; opens: string }[]>`
    WITH boundary AS (
      SELECT coalesce((SELECT max(hour) + interval '1 hour' FROM snapshot_hourly), '-infinity'::timestamptz) AS b
    ), parts AS (
      SELECT mint, date_trunc('hour', observed_at) AS hour, count(*) AS n, sum(gap_pct) AS s, count(*) FILTER (WHERE session = 'open') AS open_n
      FROM snapshots, boundary
      WHERE observed_at >= greatest(${from}, boundary.b) AND gap_pct IS NOT NULL AND drift_reason IS DISTINCT FROM 'implausible_gap'
        AND (${all} OR mint = ANY(${list}))
      GROUP BY 1, 2
      UNION ALL
      SELECT mint, hour, gap_n, gap_sum, CASE WHEN session = 'open' THEN gap_n ELSE 0 END
      FROM snapshot_hourly, boundary
      WHERE hour >= ${from} AND hour < boundary.b AND gap_n > 0 AND (${all} OR mint = ANY(${list}))
    ), hourly AS (
      SELECT mint, hour, sum(s) / sum(n) AS gap, sum(open_n) * 2 > sum(n) AS open
      FROM parts
      GROUP BY 1, 2
    )
    SELECT mint,
      array_agg((extract(epoch FROM hour) / 3600)::int ORDER BY hour) AS hours,
      array_agg(gap::float8 ORDER BY hour) AS gaps,
      string_agg(CASE WHEN open THEN '1' ELSE '0' END, '' ORDER BY hour) AS opens
    FROM hourly
    GROUP BY mint`;
  const out: Record<string, PackedSeries> = {};
  for (const row of rows) {
    const packed = packHourly(row.hours.map((hour, i) => ({ hour, gap: row.gaps[i], open: row.opens[i] === "1" })));
    if (packed) out[row.mint] = packed;
  }
  return out;
}

export function pickSeries<T>(all: Record<string, T>, mints: readonly string[]): Record<string, T> {
  const out: Record<string, T> = {};
  for (const mint of mints) if (all[mint]) out[mint] = all[mint];
  return out;
}
