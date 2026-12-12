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
}

export const ASSET_HISTORY_HOURS = 72;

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
  const rows = await db<{ observed_at: Date; mint: string; gap_pct: number; session: string }[]>`
    SELECT observed_at, mint, gap_pct, session FROM snapshots
    WHERE rwa_id = ${rwaId} AND observed_at >= ${since} AND gap_pct IS NOT NULL AND drift_reason IS DISTINCT FROM 'implausible_gap'
    ORDER BY observed_at`;
  return rows.map((row) => ({ t: row.observed_at.getTime(), mint: row.mint, gapPct: row.gap_pct, session: row.session }));
}

export interface GapBucketRecord {
  mint: string;
  k: number;
  g: number;
  session: string;
}

export async function getGapBuckets(db: Sql, rwaId: string, from: number, to: number, bucketMs: number): Promise<GapBucketRecord[]> {
  if (!Number.isInteger(bucketMs) || bucketMs < 60_000 || bucketMs % 60_000 !== 0) throw new RangeError("Bucket must be a whole number of minutes");
  const rows = await db<{ mint: string; k: Date; g: number; session: string }[]>`
    WITH samples AS (
      SELECT mint, observed_at, gap_pct, session,
        date_bin(make_interval(secs => ${bucketMs / 1000}), observed_at, TIMESTAMPTZ '2000-01-01 00:00:00+00') AS k
      FROM snapshots
      WHERE rwa_id = ${rwaId} AND observed_at >= ${new Date(from)} AND observed_at <= ${new Date(to)}
        AND gap_pct IS NOT NULL AND drift_reason IS DISTINCT FROM 'implausible_gap'
    ), by_session AS (
      SELECT mint, k, session, count(*) AS n, avg(gap_pct) AS g, max(observed_at) AS last
      FROM samples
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

export async function getFirstSnapshotAt(db: Sql, rwaId: string): Promise<number | null> {
  const [row] = await db<{ first: Date | null }[]>`SELECT min(observed_at) AS first FROM snapshots WHERE rwa_id = ${rwaId}`;
  return row?.first ? row.first.getTime() : null;
}
