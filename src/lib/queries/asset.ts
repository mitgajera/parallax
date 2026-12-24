import type { Sql } from "@/lib/db/client";
import type { AssetClass, DriftReason } from "@/lib/domain/types";

export interface AssetSummary {
  rwaId: string;
  name: string;
  ticker: string;
  assetClass: AssetClass;
  referenceSymbol: string | null;
}

export interface AssetTokenView {
  mint: string;
  coinId: string;
  symbol: string;
  issuerName: string;
  latest: {
    observedAt: number;
    tokenPriceUsd: number;
    liquidityUsd: number | null;
    multiplier: number | null;
    referencePrice: number | null;
    referenceObservedAt: number | null;
    referenceSource: string | null;
    session: string;
    gapPct: number | null;
    verdict: "premium" | "drift" | null;
    driftReason: DriftReason | null;
  } | null;
}

export interface GapPoint {
  t: number;
  mint: string;
  gapPct: number;
  session: string;
  // Set on server-bucketed history: the bucket's row count and gap sum, carried by its first point.
  n?: number;
  sum?: number;
}

export const ASSET_HISTORY_HOURS = 72;
export const GAP_HISTORY_BUCKET_MINUTES = 15;

export async function getAsset(db: Sql, rwaId: string): Promise<{ asset: AssetSummary; tokens: AssetTokenView[] } | null> {
  const [asset] = await db<{ rwa_id: string; name: string; ticker: string; asset_class: AssetClass; reference_symbol: string | null }[]>`
    SELECT rwa_id, name, ticker, asset_class, reference_symbol FROM assets WHERE rwa_id = ${rwaId}`;
  if (!asset) return null;

  const rows = await db<
    {
      mint: string;
      coin_id: string;
      symbol: string;
      issuer_name: string;
      observed_at: Date | null;
      token_price_usd: number | null;
      liquidity_usd: number | null;
      multiplier: number | null;
      reference_price: number | null;
      reference_observed_at: Date | null;
      reference_source: string | null;
      session: string | null;
      gap_pct: number | null;
      verdict: "premium" | "drift" | null;
      drift_reason: DriftReason | null;
    }[]
  >`
    SELECT t.mint, t.coin_id, t.symbol, t.issuer_name,
      s.observed_at, s.token_price_usd, s.liquidity_usd, s.multiplier,
      s.reference_price, s.reference_observed_at, s.reference_source,
      s.session, s.gap_pct, s.verdict, s.drift_reason
    FROM asset_tokens t
    LEFT JOIN LATERAL (
      SELECT * FROM snapshots s WHERE s.mint = t.mint ORDER BY s.observed_at DESC LIMIT 1
    ) s ON true
    WHERE t.rwa_id = ${rwaId}
    ORDER BY s.liquidity_usd DESC NULLS LAST, t.issuer_name`;

  return {
    asset: {
      rwaId: asset.rwa_id,
      name: asset.name,
      ticker: asset.ticker,
      assetClass: asset.asset_class,
      referenceSymbol: asset.reference_symbol,
    },
    tokens: rows.map((row) => ({
      mint: row.mint,
      coinId: row.coin_id,
      symbol: row.symbol,
      issuerName: row.issuer_name,
      latest:
        row.observed_at && row.token_price_usd !== null && row.session
          ? {
              observedAt: row.observed_at.getTime(),
              tokenPriceUsd: row.token_price_usd,
              liquidityUsd: row.liquidity_usd,
              multiplier: row.multiplier,
              referencePrice: row.reference_price,
              referenceObservedAt: row.reference_observed_at?.getTime() ?? null,
              referenceSource: row.reference_source,
              session: row.session,
              gapPct: row.gap_pct,
              verdict: row.verdict,
              driftReason: row.drift_reason,
            }
          : null,
    })),
  };
}

export async function getGapHistory(db: Sql, rwaId: string, now: number): Promise<GapPoint[]> {
  const since = new Date(now - ASSET_HISTORY_HOURS * 60 * 60 * 1000);
  const rows = await db<{ mint: string; first_at: Date; first_gap: number; first_session: string; last_at: Date; last_gap: number; last_session: string; n: number; total: number }[]>`
    SELECT mint,
      min(observed_at) AS first_at, (array_agg(gap_pct ORDER BY observed_at))[1] AS first_gap, (array_agg(session ORDER BY observed_at))[1] AS first_session,
      max(observed_at) AS last_at, (array_agg(gap_pct ORDER BY observed_at DESC))[1] AS last_gap, (array_agg(session ORDER BY observed_at DESC))[1] AS last_session,
      count(*)::int AS n, sum(gap_pct) AS total
    FROM snapshots
    WHERE rwa_id = ${rwaId} AND observed_at >= ${since} AND gap_pct IS NOT NULL AND drift_reason IS DISTINCT FROM 'implausible_gap'
    GROUP BY mint, date_bin(make_interval(mins => ${GAP_HISTORY_BUCKET_MINUTES}), observed_at, TIMESTAMPTZ '1970-01-01 00:00:00+00')`;
  const points: GapPoint[] = [];
  for (const row of rows) {
    points.push({ t: row.first_at.getTime(), mint: row.mint, gapPct: row.first_gap, session: row.first_session, n: row.n, sum: row.total });
    if (row.n > 1) points.push({ t: row.last_at.getTime(), mint: row.mint, gapPct: row.last_gap, session: row.last_session, n: 0, sum: 0 });
  }
  return points.sort((a, b) => a.t - b.t);
}

export interface GapBucketRecord {
  mint: string;
  k: number;
  g: number;
  session: string;
}

const HOUR_MS = 60 * 60 * 1000;

export async function getGapBuckets(db: Sql, rwaId: string, from: number, to: number, bucketMs: number): Promise<GapBucketRecord[]> {
  if (!Number.isInteger(bucketMs) || bucketMs < 60_000 || bucketMs % 60_000 !== 0) throw new RangeError("Bucket must be a whole number of minutes");
  const step = bucketMs / 1000;
  const hourly = bucketMs % HOUR_MS === 0;
  const rows = await db<{ mint: string; k: Date; g: number; session: string }[]>`
    WITH boundary AS (
      SELECT CASE WHEN ${hourly} THEN coalesce((SELECT max(hour) + interval '1 hour' FROM snapshot_hourly), '-infinity'::timestamptz) ELSE '-infinity'::timestamptz END AS b
    ), raw AS (
      SELECT mint, date_bin(make_interval(secs => ${step}), observed_at, TIMESTAMPTZ '2000-01-01 00:00:00+00') AS k, session,
        count(*) AS n, sum(gap_pct) AS s, max(observed_at) AS last
      FROM snapshots, boundary
      WHERE rwa_id = ${rwaId} AND observed_at >= greatest(${new Date(from)}, boundary.b) AND observed_at <= ${new Date(to)}
        AND gap_pct IS NOT NULL AND drift_reason IS DISTINCT FROM 'implausible_gap'
      GROUP BY 1, 2, 3
    ), rolled AS (
      SELECT mint, date_bin(make_interval(secs => ${step}), hour, TIMESTAMPTZ '2000-01-01 00:00:00+00') AS k, session,
        sum(gap_n) AS n, sum(gap_sum) AS s, max(gap_last_at) AS last
      FROM snapshot_hourly, boundary
      WHERE ${hourly} AND rwa_id = ${rwaId} AND hour >= ${new Date(from)} AND hour < boundary.b AND hour <= ${new Date(to)} AND gap_n > 0
      GROUP BY 1, 2, 3
    ), by_session AS (
      SELECT mint, k, session, sum(n) AS n, sum(s) / sum(n) AS g, max(last) AS last
      FROM (SELECT * FROM raw UNION ALL SELECT * FROM rolled) parts
      GROUP BY mint, k, session
    ), majority AS (
      SELECT DISTINCT ON (mint, k) mint, k, g, session
      FROM by_session
      ORDER BY mint, k, n DESC, (session = 'open'), last DESC
    )
    SELECT mint, k, g, session FROM majority
    ORDER BY k, mint COLLATE "C"`;
  return rows.map((row) => ({ mint: row.mint, k: row.k.getTime(), g: row.g, session: row.session }));
}

// Raw rows before the summaries end are only kept weekend windows, so continuous history starts at the first summary.
export async function getFirstSnapshotAt(db: Sql, rwaId: string): Promise<number | null> {
  const [row] = await db<{ first: Date | null }[]>`
    WITH boundary AS (SELECT max(hour) + interval '1 hour' AS b FROM snapshot_hourly)
    SELECT coalesce(
      (SELECT min(first_at) FROM snapshot_hourly WHERE rwa_id = ${rwaId}),
      (SELECT min(observed_at) FROM snapshots, boundary WHERE rwa_id = ${rwaId} AND (boundary.b IS NULL OR observed_at >= boundary.b))
    ) AS first`;
  return row?.first ? row.first.getTime() : null;
}

export interface SnapshotBucketRecord {
  mint: string;
  t: number;
  multiplier: number | null;
  referencePrice: number | null;
  open: boolean;
}

// The latest snapshot in each bucket; whole-hour buckets read hourly summaries for hours no longer kept raw.
export async function getSnapshotBuckets(db: Sql, mint: string, stepMs: number, since: number): Promise<SnapshotBucketRecord[]> {
  const hourly = stepMs % HOUR_MS === 0;
  const rows = await db<{ mint: string; bucket: Date; multiplier: number | null; reference_price: number | null; session: string }[]>`
    WITH boundary AS (
      SELECT CASE WHEN ${hourly} THEN coalesce((SELECT max(hour) + interval '1 hour' FROM snapshot_hourly), '-infinity'::timestamptz) ELSE '-infinity'::timestamptz END AS b
    ), points AS (
      SELECT mint, observed_at AS at, multiplier, reference_price, session
      FROM snapshots, boundary
      WHERE mint = ${mint} AND observed_at >= greatest(${new Date(since)}, boundary.b)
      UNION ALL
      SELECT mint, last_at, last_multiplier, last_reference_price, session
      FROM snapshot_hourly, boundary
      WHERE ${hourly} AND mint = ${mint} AND hour >= ${new Date(since)} AND hour < boundary.b
    )
    SELECT DISTINCT ON (bucket) mint, bucket, multiplier, reference_price, session
    FROM (SELECT *, date_bin(make_interval(secs => ${stepMs / 1000}), at, TIMESTAMPTZ '2000-01-01 00:00:00+00') AS bucket FROM points) p
    ORDER BY bucket, at DESC`;
  return rows.map((row) => ({
    mint: row.mint,
    t: row.bucket.getTime(),
    multiplier: row.multiplier,
    referencePrice: row.reference_price,
    open: row.session === "open",
  }));
}
