import { getActivity, REGISTRY_RWA_IDS } from "@/lib/market-activity/server";
import { clientIp, createIpRateLimiter } from "@/lib/trade/rate-limit";

const REQUESTS_PER_MINUTE = 20;
const limiter = createIpRateLimiter({ capacity: REQUESTS_PER_MINUTE, refillPerMinute: REQUESTS_PER_MINUTE });

export async function GET(request: Request, context: { params: Promise<{ rwaId: string }> }): Promise<Response> {
  if (!limiter.take(clientIp(request.headers))) return Response.json({ error: "Too many requests, slow down" }, { status: 429 });
  const { rwaId } = await context.params;
  if (!REGISTRY_RWA_IDS.has(rwaId)) return Response.json({ error: "Unknown asset" }, { status: 404 });

  let body;
  try {
    body = await getActivity(rwaId);
  } catch {
    return Response.json({ error: "Market activity unavailable" }, { status: 503 });
  }
  if (!body) return Response.json({ error: "Unknown asset" }, { status: 404 });
  const complete = body.tape.status === "ok" && body.holders.status !== "unavailable";
  return Response.json(body, { headers: { "cache-control": complete ? "public, max-age=5, s-maxage=10, stale-while-revalidate=30" : "no-store" } });
}
