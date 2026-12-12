import registry from "@/data/registry.json";
import { CHAT_MESSAGES_PER_MINUTE, handleTelegramWebhook } from "@/lib/alerts/bot";
import { alertsConfig } from "@/lib/alerts/config";
import { subjectIndex } from "@/lib/alerts/run";
import { defaultWalletReader } from "@/lib/alerts/wallet";
import { scheduleWalletSync } from "@/lib/alerts/wallet-sync-after";
import { sql } from "@/lib/db/client";
import type { Asset } from "@/lib/domain/types";
import { createTelegramClient } from "@/lib/sources/telegram";
import { createIpRateLimiter } from "@/lib/trade/rate-limit";

export const maxDuration = 15;

const assets = registry as Asset[];
const subjects = subjectIndex(assets);
const wallets = defaultWalletReader();
const chatLimiter = createIpRateLimiter({ capacity: CHAT_MESSAGES_PER_MINUTE, refillPerMinute: CHAT_MESSAGES_PER_MINUTE });

export async function POST(request: Request): Promise<Response> {
  const config = alertsConfig();
  if (!config) return Response.json({ error: "not configured" }, { status: 503 });
  return handleTelegramWebhook(request, {
    db: sql(),
    telegram: createTelegramClient(config.botToken),
    subjects,
    assets,
    wallets,
    webhookSecret: config.webhookSecret,
    siteUrl: config.siteUrl,
    chatLimiter,
    walletsChanged: scheduleWalletSync,
    now: Date.now,
  });
}
