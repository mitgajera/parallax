import type { Sql } from "@/lib/db/client";
import { getState } from "@/lib/db/repo";
import type { AssetClass, MarketHoliday } from "@/lib/domain/types";
import { MAX_CLOCK_SKEW_MS } from "@/lib/pricing/gap";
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
  latest_observed_at: Date | null;
  latest_gap_pct: number | null;
  latest_verdict: "premium" | "drift" | null;
  quoted_gap_pct: number | null;
}

export interface LatestGap {
  observedAt: number;
  gapPct: number | null;
  verdict: "premium" | "drift" | null;
}

// The edge was quoted from one snapshot. A newer snapshot that has lost the gap, flipped it, or shrunk it so far that
// the quoted costs would eat it means the opportunity is gone even though its row is still inside the retention window.
// Snapshot gaps come from the Price API and gross from the executable mid, so the shrink test scales gross by how much the
// snapshot gap itself moved instead of comparing the two prices directly.
export function isSuperseded(
  opportunity: { snapshotObservedAt: number; side: "buy_token" | "sell_token"; grossPct: number; bestNetPct: number | null; quotedGapPct: number | null },
  latest: LatestGap | null,
): boolean {
  if (!latest || latest.observedAt <= opportunity.snapshotObservedAt) return false;
  if (latest.verdict !== "premium" || latest.gapPct === null || !Number.isFinite(latest.gapPct)) return true;
  const expected = opportunity.side === "buy_token" ? -1 : 1;
  if (Math.sign(latest.gapPct) !== expected) return true;
  const { bestNetPct, quotedGapPct } = opportunity;
  if (bestNetPct === null || bestNetPct <= 0 || quotedGapPct === null || !Number.isFinite(quotedGapPct) || quotedGapPct === 0) return false;
  const costPct = opportunity.grossPct - bestNetPct;
  const grossNow = opportunity.grossPct * (Math.abs(latest.gapPct) / Math.abs(quotedGapPct));
  return grossNow - costPct <= 0;
}

export async function getOpportunities(db: Sql, now: number): Promise<Opportunity[]> {
  const since = new Date(now - OPPORTUNITY_MAX_AGE_MS);
  const skewLimit = new Date(now + MAX_CLOCK_SKEW_MS);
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
      o.reference_observed_at, o.token_mid_usd, o.gross_pct, o.ladder, o.best_net_pct, o.max_size_usd, o.routers,
      ls.observed_at AS latest_observed_at, ls.gap_pct AS latest_gap_pct, ls.verdict AS latest_verdict,
      (SELECT q.gap_pct FROM snapshots q WHERE q.mint = o.mint AND q.observed_at = o.snapshot_observed_at LIMIT 1) AS quoted_gap_pct
    FROM opportunities o
    JOIN asset_tokens t ON t.mint = o.mint
    JOIN assets a ON a.rwa_id = o.rwa_id
    LEFT JOIN LATERAL (
      SELECT s.observed_at, s.gap_pct, s.verdict FROM snapshots s WHERE s.mint = o.mint AND s.observed_at <= ${skewLimit} ORDER BY s.observed_at DESC LIMIT 1
    ) ls ON true
    WHERE o.computed_at >= ${since}
    ORDER BY o.best_net_pct DESC NULLS LAST, abs(o.gross_pct) DESC`;
  const current = (row: OpportunityRecord) =>
    !isSuperseded(
      { snapshotObservedAt: row.snapshot_observed_at.getTime(), side: row.side, grossPct: row.gross_pct, bestNetPct: row.best_net_pct, quotedGapPct: row.quoted_gap_pct },
      row.latest_observed_at === null ? null : { observedAt: row.latest_observed_at.getTime(), gapPct: row.latest_gap_pct, verdict: row.latest_verdict },
    );
  return rows.filter((row) => isOpen(row.asset_class) && current(row)).map((row) => ({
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
