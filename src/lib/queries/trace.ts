import type { Sql } from "postgres";

export interface TracePoint {
  t: number;
  token: number;
  real: number;
  gapPct: number;
  open: boolean;
}

export interface PriceTrace {
  rwaId: string;
  ticker: string;
  symbol: string;
  issuerName: string;
  points: TracePoint[];
}

export const TRACE_HOURS = 24;
export const TRACE_MAX_POINTS = 240;

export function downsample<T>(points: T[], max: number): T[] {
  if (points.length <= max) return points;
  const step = (points.length - 1) / (max - 1);
  return Array.from({ length: max }, (_, i) => points[Math.round(i * step)]);
}

export async function getTokenTrace(
  db: Sql,
  now: number,
  token: { mint: string; rwaId: string; ticker: string; symbol: string; issuerName: string },
  hours = TRACE_HOURS,
): Promise<PriceTrace | null> {
  const since = new Date(now - hours * 60 * 60 * 1000);
  const rows = await db<{ observed_at: Date; reference_price: number; gap_pct: number; session: string }[]>`
    SELECT observed_at, reference_price, gap_pct, session FROM snapshots
    WHERE mint = ${token.mint} AND observed_at >= ${since}
      AND gap_pct IS NOT NULL AND reference_price IS NOT NULL
    ORDER BY observed_at`;
  if (rows.length < 2) return null;

  const points = rows.map((row) => ({
    t: row.observed_at.getTime(),
    real: row.reference_price,
    token: row.reference_price * (1 + row.gap_pct / 100),
    gapPct: row.gap_pct,
    open: row.session === "open",
  }));
  return {
    rwaId: token.rwaId,
    ticker: token.ticker,
    symbol: token.symbol,
    issuerName: token.issuerName,
    points: downsample(points, TRACE_MAX_POINTS),
  };
}
