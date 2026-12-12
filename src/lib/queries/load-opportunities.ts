import { type PackedSeries, packHourly } from "@/components/board/gap-chart-geometry";
import { sql } from "@/lib/db/client";
import { getOpportunities } from "@/lib/queries/opportunities";
import type { Opportunity } from "@/lib/trade/types";

export type OpportunitiesLoad = { status: "ok"; rows: Opportunity[]; now: number } | { status: "error"; now: number };

export async function loadOpportunities(): Promise<OpportunitiesLoad> {
  const now = Date.now();
  try {
    return { status: "ok", rows: await getOpportunities(sql(), now), now };
  } catch {
    return { status: "error", now };
  }
}

const SERIES_HOURS = 72;

export async function loadGapSeries(mints: readonly string[], now: number): Promise<Record<string, PackedSeries> | null> {
  if (mints.length === 0) return {};
  try {
    const rows = await sql()<{ mint: string; hour: number; gap: number; open: boolean }[]>`
      SELECT mint, floor(extract(epoch FROM observed_at) / 3600)::int AS hour, avg(gap_pct)::float8 AS gap, avg(CASE WHEN session = 'open' THEN 1 ELSE 0 END) > 0.5 AS open
      FROM snapshots
      WHERE mint = ANY(${[...mints]}) AND observed_at >= ${new Date(now - SERIES_HOURS * 3_600_000)} AND gap_pct IS NOT NULL AND drift_reason IS DISTINCT FROM 'implausible_gap'
      GROUP BY 1, 2 ORDER BY 1, 2`;
    const byMint = new Map<string, { hour: number; gap: number; open: boolean }[]>();
    for (const row of rows) byMint.set(row.mint, [...(byMint.get(row.mint) ?? []), row]);
    const out: Record<string, PackedSeries> = {};
    for (const [mint, hours] of byMint) {
      const packed = packHourly(hours);
      if (packed) out[mint] = packed;
    }
    return out;
  } catch {
    return null;
  }
}
