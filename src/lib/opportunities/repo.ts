import type { Sql } from "@/lib/db/client";
import type { LadderRow } from "@/lib/trade/types";
import type { LatestSnapshot } from "./plan";

export interface OpportunityWrite {
  mint: string;
  rwaId: string;
  computedAt: number;
  snapshotObservedAt: number;
  session: string;
  side: "buy_token" | "sell_token";
  referenceSymbol: string;
  referencePrice: number;
  referenceObservedAt: number;
  tokenMidUsd: number;
  grossPct: number;
  ladder: LadderRow[];
  bestNetPct: number | null;
  maxSizeUsd: number | null;
  routers: string[];
}

const ms = (value: Date | null) => (value === null ? null : value.getTime());

export async function loadLatestSnapshots(db: Sql, since: number): Promise<LatestSnapshot[]> {
  const rows = await db<
    {
      mint: string;
      rwa_id: string;
      observed_at: Date;
      verdict: "premium" | "drift" | null;
      gap_pct: number | null;
      liquidity_usd: number | null;
      reference_symbol: string | null;
      reference_price: number | null;
      reference_observed_at: Date | null;
      stored_price: number | null;
      stored_observed_at: Date | null;
    }[]
  >`
    SELECT DISTINCT ON (s.mint) s.mint, s.rwa_id, s.observed_at, s.verdict, s.gap_pct, s.liquidity_usd,
      s.reference_symbol, s.reference_price, s.reference_observed_at,
      r.price AS stored_price, r.observed_at AS stored_observed_at
    FROM snapshots s
    LEFT JOIN reference_quotes r ON r.symbol = s.reference_symbol
    WHERE s.observed_at >= ${new Date(since)}
    ORDER BY s.mint, s.observed_at DESC`;
  return rows.map((row) => ({
    mint: row.mint,
    rwaId: row.rwa_id,
    observedAt: row.observed_at.getTime(),
    verdict: row.verdict,
    gapPct: row.gap_pct,
    liquidityUsd: row.liquidity_usd,
    referenceSymbol: row.reference_symbol,
    referencePrice: row.reference_price,
    referenceObservedAt: ms(row.reference_observed_at),
    storedReferencePrice: row.stored_price,
    storedReferenceObservedAt: ms(row.stored_observed_at),
  }));
}

export async function upsertOpportunity(db: Sql, row: OpportunityWrite): Promise<void> {
  const record = {
    mint: row.mint,
    rwa_id: row.rwaId,
    computed_at: new Date(row.computedAt),
    snapshot_observed_at: new Date(row.snapshotObservedAt),
    session: row.session,
    side: row.side,
    reference_symbol: row.referenceSymbol,
    reference_price: row.referencePrice,
    reference_observed_at: new Date(row.referenceObservedAt),
    token_mid_usd: row.tokenMidUsd,
    gross_pct: row.grossPct,
    ladder: db.json(row.ladder as never),
    best_net_pct: row.bestNetPct,
    max_size_usd: row.maxSizeUsd,
    routers: row.routers,
  };
  await db`
    INSERT INTO opportunities ${db(record)}
    ON CONFLICT (mint) DO UPDATE SET
      rwa_id = EXCLUDED.rwa_id,
      computed_at = EXCLUDED.computed_at,
      snapshot_observed_at = EXCLUDED.snapshot_observed_at,
      session = EXCLUDED.session,
      side = EXCLUDED.side,
      reference_symbol = EXCLUDED.reference_symbol,
      reference_price = EXCLUDED.reference_price,
      reference_observed_at = EXCLUDED.reference_observed_at,
      token_mid_usd = EXCLUDED.token_mid_usd,
      gross_pct = EXCLUDED.gross_pct,
      ladder = EXCLUDED.ladder,
      best_net_pct = EXCLUDED.best_net_pct,
      max_size_usd = EXCLUDED.max_size_usd,
      routers = EXCLUDED.routers`;
}

export async function deleteOpportunity(db: Sql, mint: string): Promise<number> {
  const result = await db`DELETE FROM opportunities WHERE mint = ${mint}`;
  return result.count;
}

export async function pruneOpportunities(db: Sql, keepMints: string[], staleBefore: number): Promise<number> {
  const result = await db`
    DELETE FROM opportunities
    WHERE NOT (mint = ANY(${keepMints})) OR computed_at < ${new Date(staleBefore)}`;
  return result.count;
}
