import type { Sql } from "@/lib/db/client";
import { ISSUER_WINDOW_DAYS, rankIssuers, roundTripCostAt, type IssuerCatalogEntry, type IssuerScore, type TokenTracking } from "@/lib/issuers/model";
import type { LadderRow } from "@/lib/trade/types";

const COST_MAX_AGE_MS = 24 * 60 * 60 * 1000;

export interface IssuerTrackingData {
  issuers: IssuerScore[];
  from: number;
  to: number;
  samples: number;
}

interface TrackingRecord {
  mint: string;
  symbol: string;
  issuer_id: string | null;
  issuer_name: string;
  rwa_id: string;
  ticker: string;
  asset_name: string;
  samples: string;
  median_abs: number;
  p90_abs: number;
  mean_gap: number;
  median_liquidity: number | null;
  ladder: LadderRow[] | null;
}

export async function getIssuerTracking(db: Sql, now: number): Promise<IssuerTrackingData> {
  const from = now - ISSUER_WINDOW_DAYS * 24 * 60 * 60 * 1000;
  const catalog = db<{ issuer_name: string; issuer_id: string | null; tokens: string }[]>`
    SELECT t.issuer_name, max(t.issuer_id) AS issuer_id, count(*) AS tokens
    FROM asset_tokens t JOIN assets a ON a.rwa_id = t.rwa_id
    WHERE a.reference_symbol IS NOT NULL
    GROUP BY t.issuer_name`;
  const rows = await db<TrackingRecord[]>`
    WITH tracked AS (
      SELECT mint, count(*) AS samples,
        percentile_cont(0.5) WITHIN GROUP (ORDER BY abs(gap_pct)) AS median_abs,
        percentile_cont(0.9) WITHIN GROUP (ORDER BY abs(gap_pct)) AS p90_abs,
        avg(gap_pct) AS mean_gap,
        percentile_cont(0.5) WITHIN GROUP (ORDER BY liquidity_usd) AS median_liquidity
      FROM snapshots
      WHERE observed_at > ${new Date(from)} AND observed_at <= ${new Date(now)}
        AND verdict = 'premium' AND gap_pct IS NOT NULL
      GROUP BY mint
    )
    SELECT tr.mint, t.symbol, t.issuer_id, t.issuer_name, t.rwa_id, a.ticker, a.name AS asset_name,
      tr.samples, tr.median_abs, tr.p90_abs, tr.mean_gap, tr.median_liquidity,
      CASE WHEN o.computed_at > ${new Date(now - COST_MAX_AGE_MS)} THEN o.ladder END AS ladder
    FROM tracked tr
    JOIN asset_tokens t ON t.mint = tr.mint
    JOIN assets a ON a.rwa_id = t.rwa_id
    LEFT JOIN opportunities o ON o.mint = tr.mint`;

  const tokens: TokenTracking[] = rows.map((row) => ({
    mint: row.mint,
    symbol: row.symbol,
    issuerId: row.issuer_id,
    issuerName: row.issuer_name,
    rwaId: row.rwa_id,
    ticker: row.ticker,
    assetName: row.asset_name,
    samples: Number(row.samples),
    medianAbsGapPct: row.median_abs,
    p90AbsGapPct: row.p90_abs,
    meanGapPct: row.mean_gap,
    medianLiquidityUsd: row.median_liquidity,
    roundTripCostPct: Array.isArray(row.ladder) ? roundTripCostAt(row.ladder) : null,
  }));
  const issuerCatalog: IssuerCatalogEntry[] = (await catalog).map((row) => ({ issuerName: row.issuer_name, issuerId: row.issuer_id, tokenCount: Number(row.tokens) }));
  return { issuers: rankIssuers(tokens, issuerCatalog), from, to: now, samples: tokens.reduce((sum, token) => sum + token.samples, 0) };
}
