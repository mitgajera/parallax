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

export async function getTokenSeries(db: Sql, mints: readonly string[] | null, now: number): Promise<Record<string, TokenSeries>> {
  if (mints !== null && mints.length === 0) return {};
  const all = mints === null;
  const rows = await db<{ mint: string; buckets: number[]; prices: number[] }[]>`
    WITH b AS (
      SELECT mint, floor(extract(epoch FROM observed_at) * 1000 / ${TOKEN_BUCKET_MS})::int AS bucket,
        avg(reference_price * (1 + gap_pct / 100))::float8 AS price
      FROM snapshots
      WHERE (${all} OR mint = ANY(${[...(mints ?? [])]}))
        AND observed_at >= ${new Date(now - TOKEN_SERIES_HOURS * 3_600_000)}
        AND gap_pct IS NOT NULL AND reference_price IS NOT NULL
        AND drift_reason IS DISTINCT FROM 'implausible_gap' AND drift_reason IS DISTINCT FROM 'stale_token'
      GROUP BY 1, 2
    )
    SELECT mint, array_agg(bucket ORDER BY bucket) AS buckets, array_agg(price ORDER BY bucket) AS prices
    FROM b
    GROUP BY mint`;
  const out: Record<string, TokenSeries> = {};
  for (const row of rows) {
    const packed = packTokenSeries(row.buckets.map((bucket, i) => ({ bucket, price: row.prices[i] })), now);
    if (packed) out[row.mint] = packed;
  }
  return out;
}
