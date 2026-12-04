import type { Sql } from "@/lib/db/client";
import { getState } from "@/lib/db/repo";
import type { AssetClass, MarketHoliday } from "@/lib/domain/types";
import { sessionFor } from "@/lib/session";
import type { LadderRow, Opportunity } from "@/lib/trade/types";

export const OPPORTUNITY_MAX_AGE_MS = 15 * 60 * 1000;

interface OpportunityRecord {
  mint: string;
  rwa_id: string;
  asset_class: AssetClass;
  ticker: string;
  asset_name: string;
  token_symbol: string;
  issuer_name: string;
  computed_at: Date;
  snapshot_observed_at: Date;
  session: string;
  side: "buy_token" | "sell_token";
  reference_symbol: string;
  reference_price: number;
  reference_observed_at: Date;
  token_mid_usd: number;
  gross_pct: number;
  ladder: LadderRow[];
  best_net_pct: number | null;
  max_size_usd: number | null;
  routers: string[];
}

export async function getOpportunities(db: Sql, now: number): Promise<Opportunity[]> {
  const since = new Date(now - OPPORTUNITY_MAX_AGE_MS);
  const holidays = (await getState<{ holidays: MarketHoliday[] }>(db, "holidays"))?.holidays ?? [];
  const openByClass = new Map<AssetClass, boolean>();
  const isOpen = (assetClass: AssetClass) => {
    let open = openByClass.get(assetClass);
    if (open === undefined) {
      open = sessionFor(assetClass, now, holidays).session === "open";
      openByClass.set(assetClass, open);
    }
    return open;
  };
  const rows = await db<OpportunityRecord[]>`
    SELECT o.mint, o.rwa_id, a.asset_class, a.ticker, a.name AS asset_name, t.symbol AS token_symbol, t.issuer_name,
      o.computed_at, o.snapshot_observed_at, o.session, o.side, o.reference_symbol, o.reference_price,
      o.reference_observed_at, o.token_mid_usd, o.gross_pct, o.ladder, o.best_net_pct, o.max_size_usd, o.routers
    FROM opportunities o
    JOIN asset_tokens t ON t.mint = o.mint
    JOIN assets a ON a.rwa_id = o.rwa_id
    WHERE o.computed_at >= ${since}
    ORDER BY o.best_net_pct DESC NULLS LAST, abs(o.gross_pct) DESC`;
  return rows.filter((row) => isOpen(row.asset_class)).map((row) => ({
    mint: row.mint,
    rwaId: row.rwa_id,
    ticker: row.ticker,
    assetName: row.asset_name,
    tokenSymbol: row.token_symbol,
    issuerName: row.issuer_name,
    computedAt: row.computed_at.getTime(),
    snapshotObservedAt: row.snapshot_observed_at.getTime(),
    session: row.session,
    side: row.side,
    referenceSymbol: row.reference_symbol,
    referencePrice: row.reference_price,
    referenceObservedAt: row.reference_observed_at.getTime(),
    tokenMidUsd: row.token_mid_usd,
    grossPct: row.gross_pct,
    ladder: row.ladder,
    bestNetPct: row.best_net_pct,
    maxSizeUsd: row.max_size_usd,
    routers: row.routers,
  }));
}
