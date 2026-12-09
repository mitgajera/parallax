import type { Sql } from "@/lib/db/client";
import type { DriftReason } from "@/lib/domain/types";
import { MAX_SNAPSHOT_AGE_MS, type LatestTokenSnapshot } from "@/lib/holdings/model";

interface SnapshotRecord {
  mint: string;
  token_price_usd: number;
  multiplier: number | null;
  gap_pct: number | null;
  verdict: "premium" | "drift" | null;
  drift_reason: DriftReason | null;
  observed_at: Date;
}

export async function getLatestSnapshots(db: Sql, mints: string[], now: number): Promise<Map<string, LatestTokenSnapshot>> {
  if (mints.length === 0) return new Map();
  const rows = await db<SnapshotRecord[]>`
    SELECT DISTINCT ON (mint) mint, token_price_usd, multiplier, gap_pct, verdict, drift_reason, observed_at
    FROM snapshots
    WHERE mint = ANY(${mints}) AND observed_at >= ${new Date(now - MAX_SNAPSHOT_AGE_MS)} AND observed_at <= ${new Date(now)}
    ORDER BY mint, observed_at DESC`;
  return new Map(
    rows.map((row) => [
      row.mint,
      {
        mint: row.mint,
        tokenPriceUsd: row.token_price_usd,
        multiplier: row.multiplier,
        gapPct: row.gap_pct,
        verdict: row.verdict,
        driftReason: row.drift_reason,
        observedAt: row.observed_at.getTime(),
      },
    ]),
  );
}
