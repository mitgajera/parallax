import { createHmac, randomBytes } from "node:crypto";
import { z } from "zod";
import registry from "@/data/registry.json";
import { sql, type Sql } from "@/lib/db/client";
import type { Asset } from "@/lib/domain/types";
import { clientIp, createIpRateLimiter, type IpRateLimiter } from "@/lib/trade/rate-limit";
import { BodyError, firstIssue, readJsonBody } from "@/lib/trade/validate";
import { TRADE_MAX_USD, TRADE_MIN_USD } from "@/lib/trade/types";
import { alertsConfig, type AlertsConfig } from "./config";
import { describeRule, MAX_MIN_SIZE_USD, MAX_THRESHOLD_PCT, MIN_THRESHOLD_PCT, type AlertSubject } from "./model";
import { countPending, createPendingAlert, deleteExpiredPending, PENDING_TTL_MS } from "./repo";
import { subjectIndex } from "./run";

export const CREATES_PER_MINUTE = 10;
export const MAX_PENDING_ALERTS = 5_000;
export const MAX_PENDING_PER_CREATOR = 5;
const NO_STORE = { "cache-control": "no-store" };

export const createAlertSchema = z.strictObject({
  mint: z.string().regex(/^[1-9A-HJ-NP-Za-km-z]{32,44}$/, "mint must be a base58 address"),
  direction: z.enum(["discount", "premium"]),
  thresholdPct: z
    .number()
    .refine(Number.isFinite, "thresholdPct must be finite")
    .refine((value) => value >= MIN_THRESHOLD_PCT && value <= MAX_THRESHOLD_PCT, `thresholdPct must be between ${MIN_THRESHOLD_PCT} and ${MAX_THRESHOLD_PCT}`),
  minSizeUsd: z
    .number()
    .refine(Number.isFinite, "minSizeUsd must be finite")
    .refine((value) => value >= 0 && value <= MAX_MIN_SIZE_USD, `minSizeUsd must be between 0 and ${MAX_MIN_SIZE_USD}`),
  tradeSizeUsd: z
    .number()
    .int("tradeSizeUsd must be whole dollars")
    .min(TRADE_MIN_USD, `tradeSizeUsd must be at least $${TRADE_MIN_USD}`)
    .max(TRADE_MAX_USD, `tradeSizeUsd must be at most $${TRADE_MAX_USD.toLocaleString("en-US")}`)
    .nullable()
    .optional(),
});

export interface CreateAlertResponse {
  link: string;
  expiresAt: number;
  description: string;
}

export interface CreateAlertDeps {
  db: Sql;
  config: AlertsConfig | null;
  subjects: Map<string, AlertSubject>;
  limiter: IpRateLimiter;
  now(): number;
  token(): string;
}

function fail(status: number, error: string): Response {
  return Response.json({ error }, { status, headers: NO_STORE });
}

export async function handleCreateAlert(request: Request, deps: CreateAlertDeps = defaultCreateAlertDeps()): Promise<Response> {
  if (!deps.config) return fail(503, "Alerts are not available yet");
  const ip = clientIp(request.headers);
  if (!deps.limiter.take(ip)) return fail(429, "Too many alerts created, slow down");
  let body: unknown;
  try {
    body = await readJsonBody(request, 1024);
  } catch (error) {
    if (error instanceof BodyError) return fail(error.status, error.message);
    throw error;
  }
  const parsed = createAlertSchema.safeParse(body);
  if (!parsed.success) return fail(400, firstIssue(parsed.error));
  const subject = deps.subjects.get(parsed.data.mint);
  if (!subject) return fail(404, "This token is not in the verified registry");

  const alert = {
    ...parsed.data,
    thresholdPct: Math.round(parsed.data.thresholdPct * 100) / 100,
    minSizeUsd: Math.round(parsed.data.minSizeUsd),
    tradeSizeUsd: parsed.data.tradeSizeUsd ?? null,
  };
  const now = deps.now();
  const token = deps.token();
  try {
    const creator = createHmac("sha256", deps.config.webhookSecret).update(ip).digest("hex");
    await deleteExpiredPending(deps.db, now);
    const pending = await countPending(deps.db, creator, now);
    if (pending.mine >= MAX_PENDING_PER_CREATOR) {
      return fail(429, `You have ${MAX_PENDING_PER_CREATOR} alerts waiting to be turned on in Telegram. Open one of those links or wait 30 minutes.`);
    }
    if (pending.total >= MAX_PENDING_ALERTS) return fail(503, "Alerts are busy, retry in a few minutes");
    await createPendingAlert(deps.db, alert, token, now, creator);
  } catch (error) {
    console.error("create alert failed:", { name: error instanceof Error ? error.name : "unknown" });
    return fail(503, "Alerts are unavailable right now");
  }
  return Response.json(
    {
      link: `https://t.me/${deps.config.botUsername}?start=${token}`,
      expiresAt: now + PENDING_TTL_MS,
      description: describeRule(alert, subject),
    } satisfies CreateAlertResponse,
    { headers: NO_STORE },
  );
}

let shared: CreateAlertDeps | null = null;

export function defaultCreateAlertDeps(): CreateAlertDeps {
  shared ??= {
    db: sql(),
    config: alertsConfig(),
    subjects: subjectIndex(registry as Asset[]),
    limiter: createIpRateLimiter({ capacity: CREATES_PER_MINUTE, refillPerMinute: CREATES_PER_MINUTE }),
    now: Date.now,
    token: () => randomBytes(32).toString("base64url"),
  };
  return shared;
}
