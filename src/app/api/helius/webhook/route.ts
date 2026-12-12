import { after } from "next/server";
import registry from "@/data/registry.json";
import { alertsConfig } from "@/lib/alerts/config";
import { subjectIndex } from "@/lib/alerts/run";
import { GLOBAL_TRADE_MESSAGES_PER_MINUTE, handleHeliusWebhook, TRADE_MESSAGES_PER_MINUTE } from "@/lib/alerts/trade-alerts";
import { sql } from "@/lib/db/client";
import type { Asset } from "@/lib/domain/types";
import { heliusWebhookSecret } from "@/lib/env";
import { createTelegramClient } from "@/lib/sources/telegram";
import { createIpRateLimiter } from "@/lib/trade/rate-limit";

export const maxDuration = 30;

const subjects = subjectIndex(registry as Asset[]);
const chatLimiter = createIpRateLimiter({ capacity: TRADE_MESSAGES_PER_MINUTE, refillPerMinute: TRADE_MESSAGES_PER_MINUTE });
const globalLimiter = createIpRateLimiter({ capacity: GLOBAL_TRADE_MESSAGES_PER_MINUTE, refillPerMinute: GLOBAL_TRADE_MESSAGES_PER_MINUTE });

export async function POST(request: Request): Promise<Response> {
  const secret = heliusWebhookSecret();
  const config = alertsConfig();
  if (!secret || !config) return Response.json({ error: "not configured" }, { status: 503 });
  return handleHeliusWebhook(request, {
    db: sql(),
    telegram: createTelegramClient(config.botToken),
    subjects,
    siteUrl: config.siteUrl,
    secret,
    chatLimiter,
    globalLimiter,
    now: Date.now,
    defer: (task) => after(task),
  });
}
