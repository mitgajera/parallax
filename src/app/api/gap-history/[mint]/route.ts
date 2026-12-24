import registry from "@/data/registry.json";
import { sql } from "@/lib/db/client";
import type { SparkPoint } from "@/lib/gap-sparkline";
import { getGapSparkPoints } from "@/lib/queries/gap-spark";
import { clientIp, createIpRateLimiter } from "@/lib/trade/rate-limit";

const REQUESTS_PER_MINUTE = 60;
const limiter = createIpRateLimiter({ capacity: REQUESTS_PER_MINUTE, refillPerMinute: REQUESTS_PER_MINUTE });
const REGISTRY_MINTS = new Set(registry.flatMap((asset) => asset.tokens.map((token) => token.mint)));

export async function GET(request: Request, context: { params: Promise<{ mint: string }> }): Promise<Response> {
  if (!limiter.take(clientIp(request.headers))) return Response.json({ error: "Too many requests, slow down" }, { status: 429 });
  const { mint } = await context.params;
  if (!REGISTRY_MINTS.has(mint)) return Response.json({ error: "Unknown token" }, { status: 404 });

  let points: SparkPoint[];
  try {
    points = await getGapSparkPoints(sql(), mint, Date.now());
  } catch {
    return Response.json({ error: "History unavailable" }, { status: 503 });
  }

  return Response.json({ points }, { headers: { "cache-control": "public, max-age=60, s-maxage=120, stale-while-revalidate=600" } });
}
