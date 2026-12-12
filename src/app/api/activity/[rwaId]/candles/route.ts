import { DEFAULT_INTERVAL, intervalSpec } from "@/lib/market-activity/intervals";
import { getCandles, REGISTRY_RWA_IDS } from "@/lib/market-activity/server";
import { clientIp, createIpRateLimiter } from "@/lib/trade/rate-limit";

const REQUESTS_PER_MINUTE = 30;
const limiter = createIpRateLimiter({ capacity: REQUESTS_PER_MINUTE, refillPerMinute: REQUESTS_PER_MINUTE });

export async function GET(request: Request, context: { params: Promise<{ rwaId: string }> }): Promise<Response> {
  if (!limiter.take(clientIp(request.headers))) return Response.json({ error: "Too many requests, slow down" }, { status: 429 });
  const { rwaId } = await context.params;
  if (!REGISTRY_RWA_IDS.has(rwaId)) return Response.json({ error: "Unknown asset" }, { status: 404 });
  const spec = intervalSpec(new URL(request.url).searchParams.get("interval") ?? DEFAULT_INTERVAL);
  if (!spec) return Response.json({ error: "Unknown interval" }, { status: 400 });

  let body;
  try {
    body = await getCandles(rwaId, spec);
  } catch {
    return Response.json({ error: "Candles unavailable" }, { status: 503 });
  }
  if (!body) return Response.json({ error: "Unknown asset" }, { status: 404 });
  if (body.candles.status !== "ok") return Response.json(body, { headers: { "cache-control": "no-store" } });
  const maxAge = Math.round(spec.ttlMs / 2000);
  return Response.json(body, { headers: { "cache-control": `public, max-age=${maxAge}, s-maxage=${maxAge * 2}, stale-while-revalidate=${maxAge * 4}` } });
}
