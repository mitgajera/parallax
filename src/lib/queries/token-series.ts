import type { Sql } from "postgres";

export const TOKEN_SERIES_HOURS = 24;
export const TOKEN_BUCKET_MS = 30 * 60_000;
const CHANGE_TOLERANCE_MS = 60 * 60_000;

export interface TokenSeries {
  b: number;
  p: (number | null)[];
  change: number | null;
}

export function packTokenSeries(buckets: readonly { bucket: number; price: number }[], now: number): TokenSeries | null {
  if (buckets.length === 0) return null;
  const first = buckets[0].bucket;
  const p: (number | null)[] = new Array(buckets[buckets.length - 1].bucket - first + 1).fill(null);
  for (const { bucket, price } of buckets) p[bucket - first] = Number(price.toPrecision(8));
  const start = buckets[0];
  const end = buckets[buckets.length - 1];
  const dayAgo = now - TOKEN_SERIES_HOURS * 3_600_000;
  const covers = start.bucket * TOKEN_BUCKET_MS <= dayAgo + CHANGE_TOLERANCE_MS && buckets.length > 1;
  const change = covers && start.price > 0 ? (end.price / start.price - 1) * 100 : null;
  return { b: first, p, change };
}

export async function getTokenSeries(db: Sql, mints: readonly string[], now: number): Promise<Record<string, TokenSeries>> {
  if (mints.length === 0) return {};
  const rows = await db<{ mint: string; bucket: number; price: number }[]>`
    SELECT mint, floor(extract(epoch FROM observed_at) * 1000 / ${TOKEN_BUCKET_MS})::int AS bucket,
      avg(reference_price * (1 + gap_pct / 100))::float8 AS price
    FROM snapshots
    WHERE mint = ANY(${[...mints]})
      AND observed_at >= ${new Date(now - TOKEN_SERIES_HOURS * 3_600_000)}
      AND gap_pct IS NOT NULL AND reference_price IS NOT NULL
      AND drift_reason IS DISTINCT FROM 'implausible_gap' AND drift_reason IS DISTINCT FROM 'stale_token'
    GROUP BY 1, 2 ORDER BY 1, 2`;
  const byMint = new Map<string, { bucket: number; price: number }[]>();
  for (const row of rows) byMint.set(row.mint, [...(byMint.get(row.mint) ?? []), row]);
  const out: Record<string, TokenSeries> = {};
  for (const [mint, buckets] of byMint) {
    const packed = packTokenSeries(buckets, now);
    if (packed) out[mint] = packed;
  }
  return out;
}
