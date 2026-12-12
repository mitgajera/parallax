import { createHash, randomInt, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import type { Sql } from "@/lib/db/client";
import type { Asset } from "@/lib/domain/types";
import type { InlineButton, TelegramBotClient } from "@/lib/sources/telegram";
import type { IpRateLimiter } from "@/lib/trade/rate-limit";
import { createIpRateLimiter } from "@/lib/trade/rate-limit";
import { BodyError, readJsonBody } from "@/lib/trade/validate";
import {
  bold,
  clip,
  esc,
  followButton,
  GAPS_BUTTON,
  gapsMessage,
  HELP_BUTTON,
  keyboard,
  links,
  MUTE_BUTTON,
  pre,
  PRE_WIDTH,
  grid,
  priceMessage,
  STATUS_BUTTON,
  timeEt,
  type BotMessage,
} from "./format";
import { ALERT_COOLDOWN_MS, ALERT_SNAPSHOT_MAX_AGE_MS, describeRule, MAX_ACTIVE_ALERTS_PER_CHAT, MAX_FOLLOWS, type AlertSubject } from "./model";
import {
  bestToken,
  DEFAULT_TIME_ZONE,
  describeDirection,
  isFresh,
  parseCommand,
  parseQuiet,
  parseThreshold,
  parseToggle,
  parseWalletArg,
  resolveCompany,
  shortAddress,
} from "./personal";
import {
  type ChatPrefs,
  deleteChat,
  followCompany,
  getChatPrefs,
  loadCompanyTokens,
  muteChat,
  setWallet,
  startSetup,
  syncHeld,
  unfollowCompany,
  updateChat,
} from "./prefs-repo";
import { activateAlert, listChatAlerts, stopAllChatAlerts, stopChatAlert } from "./repo";
import { boardUrl, chartUrl, currentSessions, tradeUrl } from "./run";
import type { WalletReader } from "./wallet";

export const CHAT_MESSAGES_PER_MINUTE = 20;
export const MARKET_READS_PER_MINUTE = 60;
export const LINK_TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;
const MIN_WEBHOOK_SECRET_LENGTH = 32;

const chatSchema = z.object({ id: z.number().int(), type: z.string(), first_name: z.string().max(256).optional(), username: z.string().max(64).optional() });

const updateSchema = z.object({
  update_id: z.number().int(),
  message: z.object({ chat: chatSchema, text: z.string().max(4096).optional() }).optional(),
  callback_query: z
    .object({
      id: z.string().min(1).max(64),
      from: z.object({ id: z.number().int() }),
      message: z.object({ chat: chatSchema }).optional(),
      data: z.string().max(64).optional(),
    })
    .optional(),
});

type CallbackQuery = NonNullable<z.infer<typeof updateSchema>["callback_query"]>;

export type CallbackAction =
  | { kind: "off"; id: number }
  | { kind: "unfollow" | "follow"; ticker: string }
  | { kind: "mute" | "help" | "status" | "gaps" };

const callbackSchema = z
  .string()
  .max(64)
  .regex(/^(?:off:\d{1,15}|(?:uf|fl):[A-Z0-9.-]{1,15}|mute|help|status|gaps)$/);

export function parseCallback(data: string | undefined): CallbackAction | null {
  const parsed = callbackSchema.safeParse(data);
  if (!parsed.success) return null;
  const [head, value] = parsed.data.split(":");
  if (head === "off") return { kind: "off", id: Number(value) };
  if (head === "uf" || head === "fl") return { kind: head === "uf" ? "unfollow" : "follow", ticker: value };
  return { kind: head as "mute" | "help" | "status" | "gaps" };
}

export interface BotDeps {
  db: Sql;
  telegram: TelegramBotClient;
  subjects: Map<string, AlertSubject>;
  assets: Asset[];
  wallets: WalletReader | null;
  webhookSecret: string;
  siteUrl: string;
  chatLimiter: IpRateLimiter;
  walletsChanged?: () => void;
  now(): number;
}

function digest(value: string): Buffer {
  return createHash("sha256").update(value).digest();
}

export function isAuthorizedWebhook(header: string | null, secret: string): boolean {
  if (!header || secret.length < MIN_WEBHOOK_SECRET_LENGTH) return false;
  return timingSafeEqual(digest(header), digest(secret));
}

const plain = (text: string, kb?: BotMessage["keyboard"]): BotMessage => (kb ? { text, keyboard: kb } : { text });

function alertsPage(deps: BotDeps) {
  return links([{ label: "Open alerts page", url: `${deps.siteUrl}/alerts` }]);
}

function withPage(deps: BotDeps, lines: string[], ...rows: InlineButton[][]): BotMessage {
  const page = alertsPage(deps);
  return plain([...lines, ...page.lines].join("\n"), keyboard(...rows, page.row));
}

const HELP_GROUPS: [string, string[]][] = [
  ["Watch", ["/follow NVDA · alert on a company", "/unfollow NVDA · stop alerts on it", "/wallet ADDRESS · alert on what a wallet holds, read only", "/wallet off · remove the wallet"]],
  ["Check now", ["/gaps · your companies now, tradable or drift", "/price NVDA · one company, token vs real"]],
  [
    "Tune",
    [
      "/threshold 50 · trigger in bps, add below, above or both",
      "/mute · pause gap alerts for 1 hour",
      "/quiet 22-7 · quiet hours in ET, or add a time zone",
      "/quiet off · end quiet hours",
      "/digest on|off · pre-open digest",
      "/weekend on|off · Weekend Signal",
    ],
  ],
  ["Manage", ["/status · your settings", "/stop 12 · turn one token alert off", "/stop · delete everything for this chat"]],
];

function helpMessage(deps: BotDeps): BotMessage {
  return withPage(
    deps,
    [
      bold("Parallax alerts"),
      "A message when a tokenized stock trades away from its real price while the market is open.",
      ...HELP_GROUPS.map(([title, entries]) => `<blockquote expandable>${bold(title)}\n${entries.map(esc).join("\n")}</blockquote>`),
    ],
    [STATUS_BUTTON, GAPS_BUTTON],
  );
}

function onboarding(deps: BotDeps): BotMessage {
  return withPage(
    deps,
    [
      bold("Welcome to Parallax"),
      "You get a message when a tokenized stock trades away from its real price while the market is open.",
      "Start with /follow NVDA, or pick companies and a wallet on the alerts page.",
      "Outside market hours a gap is drift, never a trade signal.",
    ],
    [HELP_BUTTON],
  );
}

function tickerList(rwaIds: string[], assets: Asset[]): string {
  const byId = new Map(assets.map((asset) => [asset.rwaId, asset.ticker]));
  return rwaIds.map((id) => byId.get(id) ?? id).join(", ");
}

function tickers(rwaIds: string[], assets: Asset[]): string {
  return esc(tickerList(rwaIds, assets));
}

const walletReads = createIpRateLimiter({ capacity: 30, refillPerMinute: 30 });
const marketReads = createIpRateLimiter({ capacity: MARKET_READS_PER_MINUTE, refillPerMinute: MARKET_READS_PER_MINUTE });
const BUSY = plain("Parallax is busy right now. Try again in a minute.");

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
  const head = `Wallet ${esc(shortAddress(wallet))} linked, read only.`;
  if (held === null) return `${head} Could not read its holdings right now. Parallax retries within a few hours.`;
  if (held.length === 0) return `${head} It holds no verified tokenized stocks right now.`;
  return `${head} Alerts now cover what it holds: ${tickers(held, deps.assets)}.`;
}

const STATUS_LABEL = "Quiet hours  ".length;
const STATUS_VALUE = PRE_WIDTH - STATUS_LABEL;

function settingsCard(deps: BotDeps, prefs: ChatPrefs): string[] {
  const followed = tickerList(prefs.followed, deps.assets);
  const fits = followed.length <= STATUS_VALUE;
  const onOff = (value: boolean) => (value ? "on" : "off");
  const rows = [
    ["Following", prefs.followed.length === 0 ? "none" : fits ? followed : `${prefs.followed.length} companies`],
    ["Threshold", `${prefs.thresholdBps} bps (${(prefs.thresholdBps / 100).toFixed(2)}%)`],
    ["Direction", `${describeDirection(prefs.direction)} real`],
    ["Quiet hours", prefs.quiet ? `${prefs.quiet.start}-${prefs.quiet.end} ${prefs.timeZone}` : "off"],
    ["Wallet", prefs.wallet ? `${shortAddress(prefs.wallet)}, ${prefs.walletVerified ? "verified" : "not verified"}` : "none"],
    ["Digest", onOff(prefs.digest)],
    ["Weekend", onOff(prefs.weekend)],
  ].map(([label, value]) => [label, clip(value, STATUS_VALUE)]);
  const lines = [pre(grid(rows, ["left", "left"]))];
  if (prefs.followed.length === 0) lines.push("/follow NVDA adds a company.");
  else if (!fits) lines.push(`Following: ${tickers(prefs.followed, deps.assets)}`);
  if (prefs.wallet) {
    lines.push(prefs.held.length ? `Wallet holds: ${tickers(prefs.held, deps.assets)}` : "Wallet holds no verified tokenized stocks yet.");
    if (!prefs.walletVerified) lines.push("Trade alerts need the wallet verified on the alerts page.");
  }
  lines.push("Gap alerts fire on tradable gaps only.");
  return lines;
}

async function statusMessage(deps: BotDeps, chatId: number): Promise<BotMessage> {
  const [prefs, alerts] = await Promise.all([getChatPrefs(deps.db, chatId), listChatAlerts(deps.db, chatId)]);
  const lines: string[] = prefs ? settingsCard(deps, prefs) : [];
  if (alerts.length) {
    lines.push(bold("Token alerts"));
    for (const alert of alerts) {
      const subject = deps.subjects.get(alert.mint);
      lines.push(`#${alert.id} ${esc(subject ? describeRule(alert, subject) : alert.mint)}`);
    }
  }
  if (lines.length === 0) return plain(`You have no active alerts. Create one at ${esc(deps.siteUrl)}/alerts or send /follow NVDA.`);
  return withPage(deps, [bold("Your Parallax settings"), ...lines], [GAPS_BUTTON, MUTE_BUTTON]);
}

export const UNLINKED = "Unlinked: this Parallax account is now connected to another Telegram account.";
export const CHAT_TAKEN = "This Telegram account is already linked to another Parallax account. Send /stop first.";

export function chatDisplayName(chat: { first_name?: string; username?: string }): string | null {
  if (chat.username && /^[A-Za-z0-9_]{4,32}$/.test(chat.username)) return `@${chat.username}`;
  const name = (chat.first_name ?? "").replace(/[\p{Cc}\p{Cf}]/gu, "").replace(/^[@\s]+/, "").trim().slice(0, 52).trim();
  return name ? `${name} (no username)` : null;
}

function linkCode(): string {
  return String(randomInt(0, 1_000_000)).padStart(6, "0");
}

async function start(deps: BotDeps, chatId: number, arg: string | undefined, chatName: string | null): Promise<BotMessage> {
  if (!arg) return onboarding(deps);
  if (!LINK_TOKEN_PATTERN.test(arg)) return withPage(deps, ["That link is not valid. Create a new one on Parallax."]);
  const result = await activateAlert(deps.db, arg, chatId, deps.now());
  if (result.status === "limit") return plain(`You already have ${MAX_ACTIVE_ALERTS_PER_CHAT} active alerts. Turn one off with /stop &lt;id&gt; first.`, keyboard([STATUS_BUTTON]));
  if (result.status === "activated") {
    const subject = deps.subjects.get(result.alert.mint);
    const text = esc(subject ? describeRule(result.alert, subject) : result.alert.mint);
    return plain(
      `Alert #${result.alert.id} is on: ${text}.\nYou will get one message when it triggers. /stop ${result.alert.id} turns it off.`,
      keyboard([STATUS_BUTTON, HELP_BUTTON]),
    );
  }
  const code = linkCode();
  const pending = await startSetup(deps.db, arg, chatId, chatName, code, deps.webhookSecret, deps.now());
  if (pending.status === "invalid") return withPage(deps, ["That link has expired or was already used. Create a new one on Parallax."]);
  if (pending.status === "chat_taken") return plain(CHAT_TAKEN);
  return plain(`Enter this code on Parallax to finish linking: ${code.slice(0, 3)} ${code.slice(3)}. Only enter it on Parallax yourself and never share it. If you did not start this, ignore it.`);
}

async function gaps(deps: BotDeps, chatId: number): Promise<BotMessage> {
  const prefs = await getChatPrefs(deps.db, chatId);
  const ids = prefs ? [...new Set([...prefs.followed, ...prefs.held])] : [];
  if (ids.length === 0) return plain("You do not follow any company yet. Send /follow NVDA, or /price NVDA for a one-off check.");
  if (!marketReads.take("market")) return BUSY;
  const now = deps.now();
  const sessions = await currentSessions(deps.db, now);
  const tokens = await loadCompanyTokens(deps.db, ids, now - ALERT_SNAPSHOT_MAX_AGE_MS, sessions, now);
  const tickerOf = new Map(deps.assets.map((asset) => [asset.rwaId, asset.ticker]));
  const entries = ids.map((id) => ({ ticker: tickerOf.get(id) ?? id, token: bestToken(tokens.get(id) ?? [], now) }));
  return gapsMessage(entries, sessions?.equities ?? null, now, boardUrl(deps.siteUrl));
}

async function price(deps: BotDeps, args: string[]): Promise<BotMessage> {
  const company = resolveCompany(args.length === 1 ? args[0] : undefined, deps.assets, "price");
  if (!company.ok) return plain(esc(company.error));
  if (!marketReads.take("market")) return BUSY;
  const asset = company.value;
  const now = deps.now();
  const sessions = await currentSessions(deps.db, now);
  const tokens = ((await loadCompanyTokens(deps.db, [asset.rwaId], now - ALERT_SNAPSHOT_MAX_AGE_MS, sessions, now)).get(asset.rwaId) ?? []).filter((token) =>
    isFresh(token, now),
  );
  const market = sessions ? (asset.assetClass === "commodity" ? sessions.commodities : sessions.equities) : null;
  const urls = (token: { mint: string; gapPct: number | null }) => ({
    trade: tradeUrl(deps.siteUrl, token.mint, (token.gapPct ?? 0) < 0 ? "discount" : "premium"),
    chart: chartUrl(deps.siteUrl, asset.rwaId),
  });
  return priceMessage(asset, tokens, market, now, urls, followButton(asset.ticker));
}

async function mute(deps: BotDeps, chatId: number): Promise<string> {
  const now = deps.now();
  const muted = await muteChat(deps.db, chatId, now);
  if (muted === 0) return "You have no gap alerts to mute. /follow NVDA adds one.";
  return `Gap alerts paused until ${timeEt(now + ALERT_COOLDOWN_MS)}. Digest and Weekend Signal messages still arrive.`;
}

async function follow(deps: BotDeps, chatId: number, arg: string | undefined): Promise<string> {
  const company = resolveCompany(arg, deps.assets, "follow");
  if (!company.ok) return company.error;
  const result = await followCompany(deps.db, chatId, company.value.rwaId);
  if (result === "limit") return `You already follow ${MAX_FOLLOWS} companies. /unfollow one first.`;
  return result === "already" ? `You already follow ${company.value.ticker}.` : `Following ${company.value.ticker} (${company.value.name}).`;
}

async function unfollow(deps: BotDeps, chatId: number, arg: string | undefined): Promise<string> {
  const company = resolveCompany(arg, deps.assets, "unfollow");
  if (!company.ok) return company.error;
  const ticker = company.value.ticker;
  if (await unfollowCompany(deps.db, chatId, company.value.rwaId)) return `Stopped following ${ticker}.`;
  const prefs = await getChatPrefs(deps.db, chatId);
  if (prefs?.held.includes(company.value.rwaId)) return `${ticker} is in your linked wallet, so its alerts continue. /wallet off stops wallet alerts.`;
  return `You do not follow ${ticker}.`;
}

export async function reply(deps: BotDeps, chatId: number, text: string, chatName: string | null = null): Promise<BotMessage> {
  const parsed = parseCommand(text);
  if (!parsed) return helpMessage(deps);
  const { command, args } = parsed;

  switch (command) {
    case "start":
      return args.length > 1 ? helpMessage(deps) : start(deps, chatId, args[0], chatName);
    case "help":
      return helpMessage(deps);
    case "list":
    case "alerts":
    case "status":
      return statusMessage(deps, chatId);
    case "gaps":
    case "now":
      return gaps(deps, chatId);
    case "price":
      return price(deps, args);
    case "mute":
      return plain(esc(await mute(deps, chatId)));
    case "follow": {
      const message = esc(await follow(deps, chatId, args.length === 1 ? args[0] : undefined));
      return plain(message, message.startsWith("Following") ? keyboard([GAPS_BUTTON, STATUS_BUTTON]) : undefined);
    }
    case "unfollow":
      return plain(esc(await unfollow(deps, chatId, args.length === 1 ? args[0] : undefined)));
    case "threshold": {
      const value = parseThreshold(args);
      if (!value.ok) return plain(esc(value.error));
      await updateChat(deps.db, chatId, { thresholdBps: value.value.bps, ...(value.value.direction ? { direction: value.value.direction } : {}) });
      const direction = value.value.direction ? ` ${describeDirection(value.value.direction)} real` : "";
      return plain(`Trigger set to ${value.value.bps} bps (${(value.value.bps / 100).toFixed(2)}%)${direction}.`);
    }
    case "digest":
    case "weekend": {
      const value = parseToggle(args);
      if (!value.ok) return plain(`Send /${command} on or /${command} off.`);
      await updateChat(deps.db, chatId, { [command]: value.value });
      const name = command === "digest" ? "Open digest" : "Weekend Signal messages";
      return plain(`${name} ${value.value ? "on" : "off"}.`);
    }
    case "wallet": {
      const value = parseWalletArg(args);
      if (!value.ok) return plain(esc(value.error));
      await setWallet(deps.db, chatId, value.value);
      deps.walletsChanged?.();
      if (value.value === null) return plain("Wallet removed from Parallax.");
      return plain(walletReply(deps, value.value, await refreshWallet(deps, chatId, value.value)));
    }
    case "quiet": {
      const value = parseQuiet(args);
      if (!value.ok) return plain(esc(value.error));
      if (value.value === null) {
        await updateChat(deps.db, chatId, { quiet: null });
        return plain("Quiet hours off.");
      }
      const timeZone = value.value.timeZone;
      await updateChat(deps.db, chatId, { quiet: value.value.quiet, ...(timeZone ? { timeZone } : {}) });
      const zone = timeZone ?? (await getChatPrefs(deps.db, chatId))?.timeZone ?? DEFAULT_TIME_ZONE;
      return plain(`Quiet from ${value.value.quiet.start}:00 to ${value.value.quiet.end}:00 ${esc(zone)}. Gap alerts wait until it ends.`);
    }
    case "stop": {
      if (args.length === 0) {
        const removed = await deleteChat(deps.db, chatId);
        if (removed.prefs) deps.walletsChanged?.();
        return plain(removed.prefs || removed.alerts > 0 ? "Deleted everything Parallax kept for this chat, including any wallet." : "Parallax keeps nothing for this chat.");
      }
      const id = args.length === 1 && /^\d{1,15}$/.test(args[0]) ? Number(args[0]) : null;
      if (id === null) return plain("Send /stop to delete everything, or /stop followed by an alert number, for example /stop 12.");
      return plain((await stopChatAlert(deps.db, chatId, id)) ? `Alert #${id} is off.` : `You have no active alert #${id}.`);
    }
    case "stopall": {
      const count = await stopAllChatAlerts(deps.db, chatId);
      return plain(count === 0 ? "You have no active alerts." : `Turned off ${count} ${count === 1 ? "alert" : "alerts"}.`);
    }
    default:
      return helpMessage(deps);
  }
}

export async function respond(deps: BotDeps, chatId: number, text: string, chatName: string | null = null): Promise<string> {
  return (await reply(deps, chatId, text, chatName)).text;
}

export async function answerCallback(deps: BotDeps, chatId: number, action: CallbackAction): Promise<{ toast?: string; reply?: BotMessage }> {
  switch (action.kind) {
    case "off":
      return { toast: (await stopChatAlert(deps.db, chatId, action.id)) ? `Alert #${action.id} is off.` : `Alert #${action.id} is already off.` };
    case "unfollow":
      return { toast: await unfollow(deps, chatId, action.ticker) };
    case "follow":
      return { toast: await follow(deps, chatId, action.ticker) };
    case "mute":
      return { toast: await mute(deps, chatId) };
    case "help":
      return { reply: helpMessage(deps) };
    case "status":
      return { reply: await statusMessage(deps, chatId) };
    case "gaps":
      return { reply: await gaps(deps, chatId) };
  }
}

async function handleCallbackQuery(deps: BotDeps, query: CallbackQuery): Promise<void> {
  const chat = query.message?.chat;
  if (!chat || chat.type !== "private" || chat.id !== query.from.id) return;
  if (!deps.chatLimiter.take(String(chat.id))) {
    await deps.telegram.answerCallbackQuery(query.id, "Too many taps. Try again in a minute.").catch(() => undefined);
    return;
  }
  try {
    const action = parseCallback(query.data);
    const result = action ? await answerCallback(deps, chat.id, action) : { toast: "That button no longer works. Send /help." };
    await deps.telegram.answerCallbackQuery(query.id, result.toast);
    if (result.reply) await deps.telegram.sendMessage(chat.id, result.reply.text, result.reply.keyboard);
  } catch (error) {
    console.error("telegram callback failed:", { name: error instanceof Error ? error.name : "unknown" });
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
  if (!update.success) return Response.json({ ok: true });
  if (update.data.callback_query) {
    await handleCallbackQuery(deps, update.data.callback_query);
    return Response.json({ ok: true });
  }
  const message = update.data.message;
  if (!message || message.chat.type !== "private" || !message.text) return Response.json({ ok: true });
  if (!deps.chatLimiter.take(String(message.chat.id))) return Response.json({ ok: true });

  try {
    const answer = await reply(deps, message.chat.id, message.text, chatDisplayName(message.chat));
    await deps.telegram.sendMessage(message.chat.id, answer.text, answer.keyboard);
  } catch (error) {
    console.error("telegram webhook failed:", { name: error instanceof Error ? error.name : "unknown" });
  }
  return Response.json({ ok: true });
}
