import type { Sql } from "@/lib/db/client";
import type { AssetClass, DriftReason } from "@/lib/domain/types";
import { DEFAULT_MAX_TOKEN_AGE_MS } from "@/lib/pricing/gap";
import { listedAsOf } from "@/lib/registry/listed";
import { imageForMint } from "@/lib/token-images";

export interface BoardRow {
  mint: string;
  rwaId: string;
  assetName: string;
  ticker: string;
  assetClass: AssetClass;
  tokenSymbol: string;
  issuerName: string;
  image: string | null;
  observedAt: number;
  tokenPriceUsd: number;
  liquidityUsd: number | null;
  referenceSymbol: string | null;
  referencePrice: number | null;
  referenceObservedAt: number | null;
  session: string;
  gapPct: number | null;
  verdict: "premium" | "drift" | null;
  driftReason: DriftReason | null;
  listedAs?: string | null;
}

interface BoardRecord {
  mint: string;
  rwa_id: string;
  asset_name: string;
  ticker: string;
  asset_class: AssetClass;
  token_symbol: string;
  issuer_name: string;
  observed_at: Date;
  token_price_usd: number;
  liquidity_usd: number | null;
  reference_symbol: string | null;
  reference_price: number | null;
  reference_observed_at: Date | null;
  session: string;
  gap_pct: number | null;
  verdict: "premium" | "drift" | null;
  drift_reason: DriftReason | null;
}

export const BOARD_LOOKBACK_HOURS = 7 * 24;

// An old snapshot can never stay tradable: its gap is only a last-known value.
function toRow(record: BoardRecord, now: number): BoardRow {
  const stale = now - record.observed_at.getTime() > DEFAULT_MAX_TOKEN_AGE_MS && record.verdict === "premium";
  return {
    mint: record.mint,
    rwaId: record.rwa_id,
    assetName: record.asset_name,
    ticker: record.ticker,
    assetClass: record.asset_class,
    tokenSymbol: record.token_symbol,
    issuerName: record.issuer_name,
    image: imageForMint(record.mint),
    observedAt: record.observed_at.getTime(),
    tokenPriceUsd: record.token_price_usd,
    liquidityUsd: record.liquidity_usd,
    referenceSymbol: record.reference_symbol,
    referencePrice: record.reference_price,
    referenceObservedAt: record.reference_observed_at?.getTime() ?? null,
    session: record.session,
    gapPct: record.gap_pct,
    verdict: stale ? "drift" : record.verdict,
    driftReason: stale ? "stale_token" : record.drift_reason,
    listedAs: listedAsOf(record.rwa_id),
  };
}

// Anchored on the newest snapshot, so a paused recorder shows the last prices (labelled stale) instead of nothing.
export async function getLatestBoardRows(db: Sql, now: number): Promise<BoardRow[]> {
  const latest = await getLastRecordedAt(db);
  return latest === null ? [] : getBoardRows(db, Math.min(latest, now), now);
}

export async function getBoardRows(db: Sql, now: number, staleAt = now): Promise<BoardRow[]> {
  const since = new Date(now - BOARD_LOOKBACK_HOURS * 60 * 60 * 1000);
  const records = await db<BoardRecord[]>`
    SELECT
      s.mint, s.rwa_id, a.name AS asset_name, a.ticker, a.asset_class,
      t.symbol AS token_symbol, t.issuer_name,
      s.observed_at, s.token_price_usd, s.liquidity_usd,
      COALESCE(s.reference_symbol, a.reference_symbol) AS reference_symbol, s.reference_price, s.reference_observed_at,
      s.session, s.gap_pct, s.verdict, s.drift_reason
    FROM asset_tokens t
    JOIN assets a ON a.rwa_id = t.rwa_id
    CROSS JOIN LATERAL (
      SELECT * FROM snapshots x
      WHERE x.mint = t.mint AND x.observed_at >= ${since} AND x.observed_at <= ${new Date(now)}
      ORDER BY x.observed_at DESC LIMIT 1
    ) s`;
  return records.map((record) => toRow(record, staleAt)).sort((a, b) => (b.liquidityUsd ?? 0) - (a.liquidityUsd ?? 0));
}

export async function getLastRecordedAt(db: Sql): Promise<number | null> {
  const [row] = await db<{ latest: Date | null }[]>`SELECT max(observed_at) AS latest FROM snapshots`;
  return row?.latest?.getTime() ?? null;
}
