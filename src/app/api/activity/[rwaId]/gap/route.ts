import { sql } from "@/lib/db/client";
import { createTtlCache } from "@/lib/market-activity/cache";
import { GAP_RANGES, type GapHistoryWire, type GapRangeId, gapRangeSpec, packGapHistory, windowStart } from "@/lib/market-activity/gap";
import { REGISTRY_RWA_IDS } from "@/lib/market-activity/server";
import { getFirstSnapshotAt, getGapBuckets } from "@/lib/queries/asset";
import { clientIp, createIpRateLimiter } from "@/lib/trade/rate-limit";

const REQUESTS_PER_MINUTE = 30;
const limiter = createIpRateLimiter({ capacity: REQUESTS_PER_MINUTE, refillPerMinute: REQUESTS_PER_MINUTE });
const caches = new Map<GapRangeId, ReturnType<typeof createTtlCache<GapHistoryWire>>>(GAP_RANGES.map((spec) => [spec.id, createTtlCache<GapHistoryWire>(spec.ttlMs)]));

export async function GET(request: Request, context: { params: Promise<{ rwaId: string }> }): Promise<Response> {
  if (!limiter.take(clientIp(request.headers))) return Response.json({ error: "Too many requests, slow down" }, { status: 429 });
  const { rwaId } = await context.params;
  if (!REGISTRY_RWA_IDS.has(rwaId)) return Response.json({ error: "Unknown asset" }, { status: 404 });
  const spec = gapRangeSpec(new URL(request.url).searchParams.get("range"));
  if (!spec) return Response.json({ error: "Unknown range" }, { status: 400 });

  let body: GapHistoryWire;
  try {
    body = await caches.get(spec.id)!.get(rwaId, async () => {
      const now = Date.now();
      const db = sql();
      const [rows, since] = await Promise.all([getGapBuckets(db, rwaId, windowStart(spec, now), now, spec.bucketMs), getFirstSnapshotAt(db, rwaId)]);
      return packGapHistory(rows, spec, now, since);
    });
  } catch {
    return Response.json({ error: "History unavailable" }, { status: 503 });
  }
  const maxAge = Math.round(spec.ttlMs / 2000);
  return Response.json(body, { headers: { "cache-control": `public, max-age=${maxAge}, s-maxage=${maxAge * 2}, stale-while-revalidate=${maxAge * 4}` } });
}
