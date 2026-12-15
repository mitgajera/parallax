import registry from "@/data/registry.json";
import { sql } from "@/lib/db/client";
import type { Asset } from "@/lib/domain/types";
import { createLivePrices, loadLiveContext, MAX_LIVE_MINTS } from "@/lib/live-prices/server";
import { serverEnv } from "@/lib/env";
import { createJupiterClient, JUPITER_KEYED_INTERVAL_MS, JUPITER_KEYLESS_INTERVAL_MS, type JupiterClient } from "@/lib/sources/jupiter/client";
import { createRateLimiter } from "@/lib/sources/rate-limit";
import { clientIp, createIpRateLimiter } from "@/lib/trade/rate-limit";

const REQUESTS_PER_MINUTE = 30;
const limiter = createIpRateLimiter({ capacity: REQUESTS_PER_MINUTE, refillPerMinute: REQUESTS_PER_MINUTE });
const MINT_PATTERN = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
const NO_STORE = { "cache-control": "no-store" };
// The Jupiter key allows 5 calls per 10 seconds for everything, and the recorder must win:
// live viewers get at most one upstream call per 10 seconds and share each answer for 15.
const UPSTREAM_CALLS_PER_MINUTE = 6;
const LIVE_ROUTE_TTL_MS = 15_000;
const MAX_QUEUE = 2;
const MAX_WAIT_MS = 2_500;

const budget = createIpRateLimiter({ capacity: UPSTREAM_CALLS_PER_MINUTE, refillPerMinute: UPSTREAM_CALLS_PER_MINUTE, maxKeys: 1 });
let client: JupiterClient | null = null;

// A separate client with a bounded queue, so live viewers fail fast instead of queueing behind or ahead of the recorder.
function liveJupiter(): JupiterClient {
  if (!client) {
    const apiKey = serverEnv().JUPITER_API_KEY;
    const interval = apiKey ? JUPITER_KEYED_INTERVAL_MS : JUPITER_KEYLESS_INTERVAL_MS;
    client = createJupiterClient({ apiKey, rateLimiter: createRateLimiter(interval, Date.now, { maxQueue: MAX_QUEUE, maxWaitMs: MAX_WAIT_MS }) });
  }
  return client;
}

const live = createLivePrices({
  registry: registry as Asset[],
  jupiter: { getPrices: (mints, now) => liveJupiter().getPrices(mints, now) },
  loadContext: (symbols, now) => loadLiveContext(sql(), symbols, now),
  budget: { take: () => budget.take("jupiter") },
  ttlMs: LIVE_ROUTE_TTL_MS,
});

export async function GET(request: Request): Promise<Response> {
  if (!limiter.take(clientIp(request.headers))) return Response.json({ error: "Too many requests, slow down" }, { status: 429, headers: NO_STORE });
  const raw = new URL(request.url).searchParams.get("mints") ?? "";
  if (raw.length > MAX_LIVE_MINTS * 45) return Response.json({ error: "Too many mints" }, { status: 400, headers: NO_STORE });
  const mints = [...new Set(raw.split(",").filter(Boolean))];
  if (mints.length === 0 || mints.length > MAX_LIVE_MINTS) {
    return Response.json({ error: `Pass between 1 and ${MAX_LIVE_MINTS} mints` }, { status: 400, headers: NO_STORE });
  }
  if (mints.some((mint) => !MINT_PATTERN.test(mint) || !live.isKnown(mint))) {
    return Response.json({ error: "Unknown token" }, { status: 400, headers: NO_STORE });
  }

  try {
    return Response.json(await live.get(mints), { headers: NO_STORE });
  } catch {
    return Response.json({ error: "Live prices unavailable" }, { status: 503, headers: NO_STORE });
  }
}
