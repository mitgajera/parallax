import type { Sql } from "@/lib/db/client";
import { downsample, SPARK_BUCKET_MS, type SparkPoint } from "@/lib/gap-sparkline";
import { ASSET_HISTORY_HOURS } from "@/lib/queries/asset";

// Sends only the newest row of each spark bucket, which is the row downsample() keeps.
export async function getGapSparkPoints(db: Sql, mint: string, now: number): Promise<SparkPoint[]> {
  const since = new Date(now - ASSET_HISTORY_HOURS * 60 * 60 * 1000);
  const rows = await db<{ observed_at: Date; gap_pct: number; session: string }[]>`
    SELECT DISTINCT ON (k) observed_at, gap_pct, session FROM (
      SELECT floor(extract(epoch FROM observed_at) * 1000 / ${SPARK_BUCKET_MS}) AS k, observed_at, gap_pct, session FROM snapshots
      WHERE mint = ${mint} AND observed_at >= ${since} AND gap_pct IS NOT NULL AND gap_pct NOT IN ('NaN', 'Infinity', '-Infinity') AND drift_reason IS DISTINCT FROM 'implausible_gap'
    ) b
    ORDER BY k, observed_at DESC`;
  return downsample(rows.map((row) => ({ t: row.observed_at.getTime(), gapPct: row.gap_pct, open: row.session === "open" })));
}
