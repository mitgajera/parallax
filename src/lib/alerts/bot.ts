import { createHash, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import type { Sql } from "@/lib/db/client";
import type { TelegramClient } from "@/lib/sources/telegram";
import type { IpRateLimiter } from "@/lib/trade/rate-limit";
import { BodyError, readJsonBody } from "@/lib/trade/validate";
import { describeRule, MAX_ACTIVE_ALERTS_PER_CHAT, type AlertSubject } from "./model";
import { activateAlert, listChatAlerts, stopAllChatAlerts, stopChatAlert } from "./repo";

export const CHAT_MESSAGES_PER_MINUTE = 20;
export const LINK_TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;
const MIN_WEBHOOK_SECRET_LENGTH = 32;

const updateSchema = z.object({
  update_id: z.number().int(),
  message: z
    .object({
      chat: z.object({ id: z.number().int(), type: z.string() }),
      text: z.string().max(4096).optional(),
    })
    .optional(),
});

export interface BotDeps {
  db: Sql;
  telegram: TelegramClient;
  subjects: Map<string, AlertSubject>;
  webhookSecret: string;
  siteUrl: string;
  chatLimiter: IpRateLimiter;
  now(): number;
}

function digest(value: string): Buffer {
  return createHash("sha256").update(value).digest();
}

export function isAuthorizedWebhook(header: string | null, secret: string): boolean {
  if (!header || secret.length < MIN_WEBHOOK_SECRET_LENGTH) return false;
  return timingSafeEqual(digest(header), digest(secret));
}

export function parseCommand(text: string): { command: string; arg: string | null } | null {
  const match = /^\/([a-z]+)(?:@\w+)?(?:\s+(\S+))?\s*$/i.exec(text.trim());
  return match ? { command: match[1].toLowerCase(), arg: match[2] ?? null } : null;
}

function helpText(siteUrl: string): string {
  return [
    "Parallax alerts tell you when a tokenized stock trades away from the real price while the market is open.",
    `Create one at ${siteUrl}/alerts, then tap the link it gives you.`,
    "/alerts lists your alerts. /stop <id> turns one off. /stopall turns them all off.",
  ].join("\n");
}

export async function respond(deps: BotDeps, chatId: number, text: string): Promise<string> {
  const parsed = parseCommand(text);
  if (!parsed) return helpText(deps.siteUrl);
  const { command, arg } = parsed;
  const describe = (alert: { mint: string; direction: "discount" | "premium"; thresholdPct: number; minSizeUsd: number }) => {
    const subject = deps.subjects.get(alert.mint);
    return subject ? describeRule(alert, subject) : alert.mint;
  };

  if (command === "start") {
    if (!arg) return helpText(deps.siteUrl);
    if (!LINK_TOKEN_PATTERN.test(arg)) return "That link is not valid. Create a new alert on Parallax.";
    const result = await activateAlert(deps.db, arg, chatId, deps.now());
    if (result.status === "invalid") return "That link has expired or was already used. Create a new alert on Parallax.";
    if (result.status === "limit") return `You already have ${MAX_ACTIVE_ALERTS_PER_CHAT} active alerts. Turn one off with /stop <id> first.`;
    return `Alert #${result.alert.id} is on: ${describe(result.alert)}.\nYou will get one message when it triggers. /stop ${result.alert.id} turns it off.`;
  }
  if (command === "alerts") {
    const alerts = await listChatAlerts(deps.db, chatId);
    if (alerts.length === 0) return `You have no active alerts. Create one at ${deps.siteUrl}/alerts`;
    return ["Your active alerts:", ...alerts.map((alert) => `#${alert.id} ${describe(alert)}`)].join("\n");
  }
  if (command === "stop") {
    const id = arg && /^\d{1,15}$/.test(arg) ? Number(arg) : null;
    if (id === null) return "Send /stop followed by the alert number, for example /stop 12. /alerts lists them.";
    return (await stopChatAlert(deps.db, chatId, id)) ? `Alert #${id} is off.` : `You have no active alert #${id}.`;
  }
  if (command === "stopall") {
    const count = await stopAllChatAlerts(deps.db, chatId);
    return count === 0 ? "You have no active alerts." : `Turned off ${count} ${count === 1 ? "alert" : "alerts"}.`;
  }
  return helpText(deps.siteUrl);
}

export async function handleTelegramWebhook(request: Request, deps: BotDeps): Promise<Response> {
  if (!isAuthorizedWebhook(request.headers.get("x-telegram-bot-api-secret-token"), deps.webhookSecret)) {
    return Response.json({ error: "unauthorized" }, { status: 401 });
  }
  let body: unknown;
  try {
    body = await readJsonBody(request, 64 * 1024);
  } catch (error) {
    if (error instanceof BodyError) return Response.json({ ok: true });
    throw error;
  }
  const update = updateSchema.safeParse(body);
  const message = update.success ? update.data.message : undefined;
  if (!message || message.chat.type !== "private" || !message.text) return Response.json({ ok: true });
  if (!deps.chatLimiter.take(String(message.chat.id))) return Response.json({ ok: true });

  try {
    const text = await respond(deps, message.chat.id, message.text);
    await deps.telegram.sendMessage(message.chat.id, text);
  } catch (error) {
    console.error("telegram webhook failed:", { name: error instanceof Error ? error.name : "unknown" });
  }
  return Response.json({ ok: true });
}
