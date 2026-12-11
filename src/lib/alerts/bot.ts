import { createHash, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import type { Sql } from "@/lib/db/client";
import type { Asset } from "@/lib/domain/types";
import type { TelegramClient } from "@/lib/sources/telegram";
import type { IpRateLimiter } from "@/lib/trade/rate-limit";
import { BodyError, readJsonBody } from "@/lib/trade/validate";
import { describeRule, MAX_ACTIVE_ALERTS_PER_CHAT, MAX_FOLLOWS, type AlertSubject } from "./model";
import {
  DEFAULT_TIME_ZONE,
  describeDirection,
  parseCommand,
  parseQuiet,
  parseThreshold,
  parseToggle,
  parseWalletArg,
  resolveCompany,
  shortAddress,
} from "./personal";
import { activateSetup, deleteChat, followCompany, getChatPrefs, setWallet, syncHeld, unfollowCompany, updateChat } from "./prefs-repo";
import { activateAlert, listChatAlerts, stopAllChatAlerts, stopChatAlert } from "./repo";
import { createIpRateLimiter } from "@/lib/trade/rate-limit";
import type { WalletReader } from "./wallet";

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
  assets: Asset[];
  wallets: WalletReader | null;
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

function helpText(siteUrl: string): string {
  return [
    "Parallax tells you when a tokenized stock trades away from the real price while the market is open.",
    `Set up on ${siteUrl}/alerts or here:`,
    "/follow NVDA, /unfollow NVDA",
    "/wallet <address> alerts on what you hold, /wallet off",
    "/threshold 50 (bps), optionally below, above or both",
    "/digest on|off before the NYSE open, /weekend on|off for the Weekend Signal",
    "/quiet 22-7 quiet hours (ET, or add a time zone), /quiet off",
    "/list shows everything. /stop deletes everything for this chat. /stop <id> turns one token alert off.",
  ].join("\n");
}

function tickers(rwaIds: string[], assets: Asset[]): string {
  const byId = new Map(assets.map((asset) => [asset.rwaId, asset.ticker]));
  return rwaIds.map((id) => byId.get(id) ?? id).join(", ");
}

const walletReads = createIpRateLimiter({ capacity: 30, refillPerMinute: 30 });

async function refreshWallet(deps: BotDeps, chatId: number, wallet: string): Promise<string[] | null> {
  if (!deps.wallets || !walletReads.take("wallet-reads")) return null;
  try {
    const held = await deps.wallets.heldRwaIds(wallet);
    return (await syncHeld(deps.db, chatId, wallet, held, deps.now())) ? held : null;
  } catch (error) {
    console.error("wallet holdings refresh failed:", { name: error instanceof Error ? error.name : "unknown" });
    return null;
  }
}

function walletReply(deps: BotDeps, wallet: string, held: string[] | null): string {
  const head = `Wallet ${shortAddress(wallet)} linked, read only.`;
  if (held === null) return `${head} Could not read its holdings right now. Parallax retries within a few hours.`;
  if (held.length === 0) return `${head} It holds no verified tokenized stocks right now.`;
  return `${head} Alerts now cover what it holds: ${tickers(held, deps.assets)}.`;
}

async function listText(deps: BotDeps, chatId: number): Promise<string> {
  const [prefs, alerts] = await Promise.all([getChatPrefs(deps.db, chatId), listChatAlerts(deps.db, chatId)]);
  const lines: string[] = [];
  if (prefs) {
    lines.push(
      prefs.followed.length ? `Following (${prefs.followed.length}): ${tickers(prefs.followed, deps.assets)}` : "Following: none. /follow NVDA adds one.",
      prefs.wallet
        ? `Wallet ${shortAddress(prefs.wallet)}: ${prefs.held.length ? `holds ${tickers(prefs.held, deps.assets)}` : "no verified holdings found yet"}`
        : "Wallet: none",
      `Trigger: ${prefs.thresholdBps} bps (${(prefs.thresholdBps / 100).toFixed(2)}%) ${describeDirection(prefs.direction)} real, tradable gaps only`,
      `Open digest: ${prefs.digest ? "on" : "off"}. Weekend Signal: ${prefs.weekend ? "on" : "off"}.`,
      `Quiet hours: ${prefs.quiet ? `${prefs.quiet.start}-${prefs.quiet.end} ${prefs.timeZone}` : "off"}`,
    );
  }
  if (alerts.length) {
    lines.push("Token alerts:");
    for (const alert of alerts) {
      const subject = deps.subjects.get(alert.mint);
      lines.push(`#${alert.id} ${subject ? describeRule(alert, subject) : alert.mint}`);
    }
  }
  return lines.length ? lines.join("\n") : `You have no active alerts. Create one at ${deps.siteUrl}/alerts or send /follow NVDA.`;
}

async function start(deps: BotDeps, chatId: number, arg: string | undefined): Promise<string> {
  if (!arg) return helpText(deps.siteUrl);
  if (!LINK_TOKEN_PATTERN.test(arg)) return "That link is not valid. Create a new one on Parallax.";
  const result = await activateAlert(deps.db, arg, chatId, deps.now());
  if (result.status === "limit") return `You already have ${MAX_ACTIVE_ALERTS_PER_CHAT} active alerts. Turn one off with /stop <id> first.`;
  if (result.status === "activated") {
    const subject = deps.subjects.get(result.alert.mint);
    const text = subject ? describeRule(result.alert, subject) : result.alert.mint;
    return `Alert #${result.alert.id} is on: ${text}.\nYou will get one message when it triggers. /stop ${result.alert.id} turns it off.`;
  }
  const setup = await activateSetup(deps.db, arg, chatId, deps.now());
  if (!setup) return "That link has expired or was already used. Create a new one on Parallax.";
  const lines = [
    "Personal alerts are on.",
    setup.rwaIds.length ? `Following: ${tickers(setup.rwaIds, deps.assets)}` : "",
    `Trigger: ${setup.thresholdBps} bps ${describeDirection(setup.direction)} real, while the market is open.`,
  ];
  if (setup.wallet) lines.push(walletReply(deps, setup.wallet, await refreshWallet(deps, chatId, setup.wallet)));
  lines.push("/list shows your settings. /stop deletes everything.");
  return lines.filter(Boolean).join("\n");
}

export async function respond(deps: BotDeps, chatId: number, text: string): Promise<string> {
  const parsed = parseCommand(text);
  if (!parsed) return helpText(deps.siteUrl);
  const { command, args } = parsed;

  switch (command) {
    case "start":
      return args.length > 1 ? helpText(deps.siteUrl) : start(deps, chatId, args[0]);
    case "list":
    case "alerts":
      return listText(deps, chatId);
    case "follow": {
      const company = resolveCompany(args.length === 1 ? args[0] : undefined, deps.assets);
      if (!company.ok) return company.error;
      const result = await followCompany(deps.db, chatId, company.value.rwaId);
      if (result === "limit") return `You already follow ${MAX_FOLLOWS} companies. /unfollow one first.`;
      return result === "already" ? `You already follow ${company.value.ticker}.` : `Following ${company.value.ticker} (${company.value.name}).`;
    }
    case "unfollow": {
      const company = resolveCompany(args.length === 1 ? args[0] : undefined, deps.assets);
      if (!company.ok) return company.error;
      return (await unfollowCompany(deps.db, chatId, company.value.rwaId)) ? `Stopped following ${company.value.ticker}.` : `You do not follow ${company.value.ticker}.`;
    }
    case "threshold": {
      const value = parseThreshold(args);
      if (!value.ok) return value.error;
      await updateChat(deps.db, chatId, { thresholdBps: value.value.bps, ...(value.value.direction ? { direction: value.value.direction } : {}) });
      const direction = value.value.direction ? ` ${describeDirection(value.value.direction)} real` : "";
      return `Trigger set to ${value.value.bps} bps (${(value.value.bps / 100).toFixed(2)}%)${direction}.`;
    }
    case "digest":
    case "weekend": {
      const value = parseToggle(args);
      if (!value.ok) return `Send /${command} on or /${command} off.`;
      await updateChat(deps.db, chatId, { [command]: value.value });
      const name = command === "digest" ? "Open digest" : "Weekend Signal messages";
      return `${name} ${value.value ? "on" : "off"}.`;
    }
    case "wallet": {
      const value = parseWalletArg(args);
      if (!value.ok) return value.error;
      await setWallet(deps.db, chatId, value.value);
      if (value.value === null) return "Wallet removed from Parallax.";
      return walletReply(deps, value.value, await refreshWallet(deps, chatId, value.value));
    }
    case "quiet": {
      const value = parseQuiet(args);
      if (!value.ok) return value.error;
      if (value.value === null) {
        await updateChat(deps.db, chatId, { quiet: null });
        return "Quiet hours off.";
      }
      const timeZone = value.value.timeZone;
      await updateChat(deps.db, chatId, { quiet: value.value.quiet, ...(timeZone ? { timeZone } : {}) });
      const zone = timeZone ?? (await getChatPrefs(deps.db, chatId))?.timeZone ?? DEFAULT_TIME_ZONE;
      return `Quiet from ${value.value.quiet.start}:00 to ${value.value.quiet.end}:00 ${zone}. Gap alerts wait until it ends.`;
    }
    case "stop": {
      if (args.length === 0) {
        const removed = await deleteChat(deps.db, chatId);
        return removed.prefs || removed.alerts > 0 ? "Deleted everything Parallax kept for this chat, including any wallet." : "Parallax keeps nothing for this chat.";
      }
      const id = args.length === 1 && /^\d{1,15}$/.test(args[0]) ? Number(args[0]) : null;
      if (id === null) return "Send /stop to delete everything, or /stop followed by an alert number, for example /stop 12.";
      return (await stopChatAlert(deps.db, chatId, id)) ? `Alert #${id} is off.` : `You have no active alert #${id}.`;
    }
    case "stopall": {
      const count = await stopAllChatAlerts(deps.db, chatId);
      return count === 0 ? "You have no active alerts." : `Turned off ${count} ${count === 1 ? "alert" : "alerts"}.`;
    }
    default:
      return helpText(deps.siteUrl);
  }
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
