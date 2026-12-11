import { ACTIONS_JSON, actionJson, actionPreflight } from "@/lib/actions/spec";
import { clientIp, createIpRateLimiter } from "@/lib/trade/rate-limit";

const limiter = createIpRateLimiter({ capacity: 60, refillPerMinute: 60 });

export function GET(request: Request): Response {
  if (!limiter.take(clientIp(request.headers))) return actionJson({ message: "Too many requests, slow down" }, 429);
  return actionJson(ACTIONS_JSON);
}

export function OPTIONS(): Response {
  return actionPreflight();
}
