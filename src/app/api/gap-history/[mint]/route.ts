import registry from "@/data/registry.json";
import { sql } from "@/lib/db/client";
import { downsample } from "@/lib/gap-sparkline";
import { ASSET_HISTORY_HOURS } from "@/lib/queries/asset";
import { clientIp, createIpRateLimiter } from "@/lib/trade/rate-limit";

const REQUESTS_PER_MINUTE = 60;
const limiter = createIpRateLimiter({ capacity: REQUESTS_PER_MINUTE, refillPerMinute: REQUESTS_PER_MINUTE });
const REGISTRY_MINTS = new Set(registry.flatMap((asset) => asset.tokens.map((token) => token.mint)));

interface HistoryRecord {
  observed_at: Date;
  gap_pct: number;
  session: string;
}

export async function GET(request: Request, context: { params: Promise<{ mint: string }> }): Promise<Response> {
  if (!limiter.take(clientIp(request.headers))) return Response.json({ error: "Too many requests, slow down" }, { status: 429 });
  const { mint } = await context.params;
  if (!REGISTRY_MINTS.has(mint)) return Response.json({ error: "Unknown token" }, { status: 404 });

  const since = new Date(Date.now() - ASSET_HISTORY_HOURS * 60 * 60 * 1000);
  let rows: HistoryRecord[];
  try {
    rows = await sql()<HistoryRecord[]>`
      SELECT observed_at, gap_pct, session FROM snapshots
      WHERE mint = ${mint} AND observed_at >= ${since} AND gap_pct IS NOT NULL AND drift_reason IS DISTINCT FROM 'implausible_gap'
      ORDER BY observed_at`;
  } catch {
    return Response.json({ error: "History unavailable" }, { status: 503 });
  }

  const points = downsample(rows.map((row) => ({ t: row.observed_at.getTime(), gapPct: row.gap_pct, open: row.session === "open" })));
  return Response.json({ points }, { headers: { "cache-control": "public, max-age=60, s-maxage=120, stale-while-revalidate=600" } });
}
