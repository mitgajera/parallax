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
    WHERE rwa_id = ${rwaId} AND observed_at >= ${since} AND gap_pct IS NOT NULL
    ORDER BY observed_at`;
  return rows.map((row) => ({ t: row.observed_at.getTime(), mint: row.mint, gapPct: row.gap_pct, session: row.session }));
}
