import type { Sql } from "@/lib/db/client";
import { getState } from "@/lib/db/repo";
import type { Asset, MarketHoliday, SessionState } from "@/lib/domain/types";
import type { LiveSessions } from "@/lib/live-verdict";
import { getWeekendSignal } from "@/lib/queries/weekend";
import { commoditySession } from "@/lib/session/commodity";
import { nyWallTime } from "@/lib/session/ny-time";
import { type MarketClosure, usEquitySession, weekendClosures } from "@/lib/session/us-equity";
import { TelegramError, type TelegramClient } from "@/lib/sources/telegram";
import { committedMoves, lockAtFor } from "@/lib/weekend/commit";
import { alertMessage, digestMessage, followAlertMessage, weekendLockedMessage, weekendScoredMessage, type BotMessage, type CompanyEntry } from "./format";
import { ALERT_COOLDOWN_MS, ALERT_SNAPSHOT_MAX_AGE_MS, evaluateAlerts, type AlertFire, type AlertSubject } from "./model";
import {
  bestToken,
  digestOpenAt,
  evaluateFollows,
  inQuietHours,
  MAX_FIRES_PER_MESSAGE,
  type CompanyToken,
  type FollowFire,
  type WeekendMove,
} from "./personal";
import {
  claimFollowFire,
  claimNotice,
  companyTickers,
  confirmedCommitPayload,
  deleteExpiredSetups,
  forgetChatPrefs,
  loadCompanyTokens,
  loadFollowRules,
  type NoticeChat, noticeChats,
  rearmFollows,
  releaseFollowFire,
  releaseNotice,
  staleWallets,
  syncHeld,
  tokenCompanies,
} from "./prefs-repo";
import {
  claimFire,
  deleteExpiredPending,
  loadActiveRules,
  loadAlertOpportunities,
  loadAlertSnapshots,
  rearmAlerts,
  recordAlertEvent,
  releaseFire,
  stopChat,
} from "./repo";
import type { WalletReader } from "./wallet";

export const MAX_SENDS_PER_RUN = 25;
export const SEND_BUDGET_MS = 15_000;
export const WALLET_REFRESH_MS = 6 * 60 * 60 * 1000;
export const WALLETS_PER_RUN = 1;
export const WEEKEND_SCORED_WINDOW_MS = 6 * 60 * 60 * 1000;
export const WEEKEND_SCORED_CHECK_MS = 5 * 60 * 1000;

export interface AlertRunDeps {
  db: Sql;
  telegram: TelegramClient;
  subjects: Map<string, AlertSubject>;
  siteUrl: string;
  wallets?: WalletReader | null;
  clock?: () => number;
}

export interface AlertRunResult {
  active: number;
  fired: number;
  delivered: number;
  rearmed: number;
  expiredPending: number;
  followFired: number;
  digests: number;
  weekendNotices: number;
  walletsRefreshed: number;
}

export function subjectIndex(assets: Asset[]): Map<string, AlertSubject> {
  return new Map(
    assets.flatMap((asset) =>
      asset.tokens.map(
        (token) =>
          [token.mint, { rwaId: asset.rwaId, name: asset.name, assetClass: asset.assetClass, tokenSymbol: token.symbol, issuerName: token.issuerName, ticker: asset.ticker }] as const,
      ),
    ),
  );
}

function eventOf(item: AlertFire, now: number) {
  return { alertId: item.rule.id, firedAt: now, gapPct: item.snapshot.gapPct!, snapshotObservedAt: item.snapshot.observedAt };
}

export function tradeUrl(siteUrl: string, mint: string, direction: "discount" | "premium", sizeUsd: number | null = null): string {
  const size = sizeUsd ? `&size=${Math.round(sizeUsd)}` : "";
  return `${siteUrl}/trade/${encodeURIComponent(mint)}?side=${direction === "discount" ? "buy" : "sell"}${size}`;
}

export function chartUrl(siteUrl: string, rwaId: string): string {
  return `${siteUrl}/asset/${encodeURIComponent(rwaId)}`;
}

export function boardUrl(siteUrl: string): string {
  return `${siteUrl}/markets`;
}

type SendResult = "sent" | "blocked" | "failed" | "skipped";

class Sender {
  private sends = 0;
  private halted = false;
  private readonly started: number;
  readonly blocked = new Set<number>();

  constructor(
    private readonly db: Sql,
    private readonly telegram: TelegramClient,
    private readonly clock: () => number,
  ) {
    this.started = clock();
  }

  canSend(chatId: number): boolean {
    return !this.halted && this.sends < MAX_SENDS_PER_RUN && this.clock() - this.started <= SEND_BUDGET_MS && !this.blocked.has(chatId);
  }

  async send(chatId: number, message: BotMessage): Promise<{ result: SendResult; status: number }> {
    if (!this.canSend(chatId)) return { result: "skipped", status: 0 };
    this.sends++;
    try {
      await this.telegram.sendMessage(chatId, message.text, message.keyboard);
      return { result: "sent", status: 200 };
    } catch (caught) {
      const status = caught instanceof TelegramError ? caught.status : 0;
      if (caught instanceof TelegramError && caught.chatUnavailable) {
        this.blocked.add(chatId);
        await stopChat(this.db, chatId);
        await forgetChatPrefs(this.db, chatId);
        return { result: "blocked", status };
      }
      this.halted = true;
      return { result: "failed", status };
    }
  }
}

export interface MarketSessions extends LiveSessions {
  equities: SessionState;
  commodities: SessionState;
}

function liveSessions(now: number, holidays: MarketHoliday[]): MarketSessions | null {
  try {
    return { equities: usEquitySession(now, holidays), commodities: commoditySession(now) };
  } catch {
    return null;
  }
}

export async function loadHolidays(db: Sql): Promise<MarketHoliday[]> {
  return (await getState<{ holidays: MarketHoliday[] }>(db, "holidays"))?.holidays ?? [];
}

export async function currentSessions(db: Sql, now: number): Promise<MarketSessions | null> {
  return liveSessions(now, await loadHolidays(db));
}

async function runTokenAlerts(deps: AlertRunDeps, sender: Sender, sessions: LiveSessions | null, now: number) {
  const { db, subjects, siteUrl } = deps;
  const rules = await loadActiveRules(db);
  if (rules.length === 0) return { active: 0, fired: 0, delivered: 0, rearmed: 0 };
  const mints = [...new Set(rules.map((rule) => rule.mint))];
  const [snapshots, opportunities] = await Promise.all([
    loadAlertSnapshots(db, mints, now - ALERT_SNAPSHOT_MAX_AGE_MS, sessions, now),
    loadAlertOpportunities(db, mints),
  ]);
  const { fire, rearm } = evaluateAlerts({ rules, snapshots, opportunities, now });
  await rearmAlerts(db, rearm);

  const chatOf = new Map(rules.map((rule) => [rule.id, rule.chatId]));
  let fired = 0;
  let delivered = 0;
  for (const item of fire) {
    const chatId = chatOf.get(item.rule.id)!;
    const subject = subjects.get(item.rule.mint);
    if (!subject || !sender.canSend(chatId)) continue;
    if (!(await claimFire(db, item.rule.id, now, ALERT_COOLDOWN_MS))) continue;
    fired++;
    const trade = tradeUrl(siteUrl, item.rule.mint, item.rule.direction, item.rule.tradeSizeUsd);
    const { result, status } = await sender.send(chatId, alertMessage(item, subject, { trade, chart: chartUrl(siteUrl, subject.rwaId) }));
    if (result === "sent") {
      delivered++;
      await recordAlertEvent(db, { ...eventOf(item, now), delivered: true, error: null });
      continue;
    }
    await recordAlertEvent(db, { ...eventOf(item, now), delivered: false, error: `telegram ${status}` });
    if (result !== "blocked") await releaseFire(db, item.rule.id, item.rule.lastFiredAt);
  }
  return { active: rules.length, fired, delivered, rearmed: rearm.length };
}

async function runFollowAlerts(deps: AlertRunDeps, sender: Sender, sessions: LiveSessions | null, now: number): Promise<number> {
  const { db, siteUrl } = deps;
  const { chats, follows } = await loadFollowRules(db);
  if (follows.length === 0) return 0;
  const tokens = await loadCompanyTokens(db, [...new Set(follows.map((f) => f.rwaId))], now - ALERT_SNAPSHOT_MAX_AGE_MS, sessions, now);
  const { fire, rearm } = evaluateFollows({ chats, follows, tokens, now });
  await rearmFollows(db, rearm);

  const byChat = new Map<number, FollowFire[]>();
  for (const item of fire) byChat.set(item.follow.chatId, [...(byChat.get(item.follow.chatId) ?? []), item]);
  let sent = 0;
  for (const [chatId, items] of byChat) {
    if (!sender.canSend(chatId)) continue;
    const claimed: FollowFire[] = [];
    for (const item of items.slice(0, MAX_FIRES_PER_MESSAGE)) {
      if (await claimFollowFire(db, item.follow, now, ALERT_COOLDOWN_MS)) claimed.push(item);
    }
    if (claimed.length === 0) continue;
    const direction = (gap: number) => (gap < 0 ? "discount" : "premium");
    const links = (token: CompanyToken) => ({ trade: tradeUrl(siteUrl, token.mint, direction(token.gapPct!)), chart: chartUrl(siteUrl, token.rwaId) });
    const { result } = await sender.send(chatId, followAlertMessage(claimed, links));
    if (result === "sent") sent += claimed.length;
    else if (result !== "blocked") for (const item of claimed) await releaseFollowFire(db, item.follow);
  }
  return sent;
}

const NOTICE_PAGES = 20;

// Chats in quiet hours are never claimed, so page past them rather than letting them fill every run.
async function awakeNoticeChats(db: Sql, column: Parameters<typeof noticeChats>[1], key: number, now: number): Promise<NoticeChat[]> {
  const awake: NoticeChat[] = [];
  let after: number | null = null;
  for (let page = 0; page < NOTICE_PAGES && awake.length < MAX_SENDS_PER_RUN; page++) {
    const rows = await noticeChats(db, column, key, MAX_SENDS_PER_RUN, after);
    for (const chat of rows) if (!inQuietHours(now, chat.quiet, chat.timeZone)) awake.push(chat);
    if (rows.length < MAX_SENDS_PER_RUN) break;
    after = rows.at(-1)!.chatId;
  }
  return awake.slice(0, MAX_SENDS_PER_RUN);
}

async function runDigests(db: Sql, siteUrl: string, sender: Sender, sessions: LiveSessions | null, holidays: MarketHoliday[], now: number): Promise<number> {
  const openAt = digestOpenAt(now, holidays);
  if (openAt === null) return 0;
  const chats = await awakeNoticeChats(db, "last_digest_open_at", openAt, now);
  if (chats.length === 0) return 0;
  const rwaIds = [...new Set(chats.flatMap((chat) => chat.rwaIds))];
  const [tokens, tickers] = await Promise.all([loadCompanyTokens(db, rwaIds, now - ALERT_SNAPSHOT_MAX_AGE_MS, sessions, now), companyTickers(db, rwaIds)]);
  let sent = 0;
  for (const chat of chats) {
    if (!sender.canSend(chat.chatId)) continue;
    if (!(await claimNotice(db, "last_digest_open_at", chat.chatId, openAt))) continue;
    const entries: CompanyEntry[] = chat.rwaIds.map((id) => ({ ticker: tickers.get(id) ?? id, token: bestToken(tokens.get(id) ?? [], now) }));
    const { result } = await sender.send(chat.chatId, digestMessage(openAt, entries, boardUrl(siteUrl)));
    if (result === "sent") sent++;
    else if (result !== "blocked") await releaseNotice(db, "last_digest_open_at", chat.chatId, chat.previous);
  }
  return sent;
}

let lastScoredCheck: { closeAt: number; at: number } | null = null;

async function weekendMoves(db: Sql, closure: MarketClosure, now: number, phase: "locked" | "scored") {
  if (phase === "locked") {
    const payload = await confirmedCommitPayload(db, closure.closeAt);
    if (payload === null) return null;
    const moves = committedMoves(payload);
    const companies = await tokenCompanies(db, [...moves.keys()]);
    const list = [...moves].flatMap(([mint, impliedMovePct]) => {
      const company = companies.get(mint);
      return company ? [{ rwaId: company.rwaId, move: { ticker: company.ticker, tokenSymbol: company.tokenSymbol, impliedMovePct } }] : [];
    });
    return { count: moves.size, list, summary: null };
  }
  if (lastScoredCheck && lastScoredCheck.closeAt === closure.closeAt && now - lastScoredCheck.at < WEEKEND_SCORED_CHECK_MS) return null;
  lastScoredCheck = { closeAt: closure.closeAt, at: now };
  const result = (await getWeekendSignal(db, now)).weekends.find((weekend) => weekend.closure.closeAt === closure.closeAt);
  if (!result || result.phase !== "scored") return null;
  const list = result.rows.flatMap((row) =>
    row.status === "scored" && row.liquid
      ? [{ rwaId: row.rwaId, move: { ticker: row.ticker, tokenSymbol: row.tokenSymbol, impliedMovePct: row.impliedMovePct, actualMovePct: row.actualMovePct } }]
      : [],
  );
  return { count: result.summary.scored, list, summary: result.summary };
}

async function runWeekend(deps: AlertRunDeps, sender: Sender, holidays: MarketHoliday[], now: number): Promise<number> {
  const { db, siteUrl } = deps;
  const closure = weekendClosures(nyWallTime(now - 7 * 24 * 60 * 60 * 1000).date, nyWallTime(now).date, holidays)
    .filter((c) => c.closeAt <= now)
    .at(-1);
  if (!closure) return 0;
  const phase = now >= lockAtFor(closure) && now < closure.openAt ? "locked" : now >= closure.openAt && now < closure.openAt + WEEKEND_SCORED_WINDOW_MS ? "scored" : null;
  if (!phase) return 0;
  const column = phase === "locked" ? "last_weekend_locked_at" : "last_weekend_scored_at";
  const chats = await awakeNoticeChats(db, column, closure.closeAt, now);
  if (chats.length === 0) return 0;
  const data = await weekendMoves(db, closure, now, phase);
  if (!data) return 0;

  let sent = 0;
  for (const chat of chats) {
    if (!sender.canSend(chat.chatId)) continue;
    if (!(await claimNotice(db, column, chat.chatId, closure.closeAt))) continue;
    const followed = new Set(chat.rwaIds);
    const mine: WeekendMove[] = data.list.filter((entry) => followed.has(entry.rwaId)).map((entry) => entry.move);
    const url = `${siteUrl}/weekend`;
    const message = data.summary ? weekendScoredMessage(data.summary, mine, url) : weekendLockedMessage(closure.openAt, data.count, mine, url);
    const { result } = await sender.send(chat.chatId, message);
    if (result === "sent") sent++;
    else if (result !== "blocked") await releaseNotice(db, column, chat.chatId, chat.previous);
  }
  return sent;
}

async function refreshWallets(db: Sql, wallets: WalletReader, now: number): Promise<number> {
  let refreshed = 0;
  for (const { chatId, wallet } of await staleWallets(db, now - WALLET_REFRESH_MS, WALLETS_PER_RUN)) {
    try {
      if (await syncHeld(db, chatId, wallet, await wallets.heldRwaIds(wallet), now)) refreshed++;
    } catch (error) {
      console.error("wallet holdings refresh failed:", { name: error instanceof Error ? error.name : "unknown" });
    }
  }
  return refreshed;
}

export async function runAlerts(deps: AlertRunDeps, now: number): Promise<AlertRunResult> {
  const { db, telegram, clock = Date.now } = deps;
  const expiredPending = (await deleteExpiredPending(db, now)) + (await deleteExpiredSetups(db, now));
  const holidays = await loadHolidays(db);
  const sessions = liveSessions(now, holidays);
  const sender = new Sender(db, telegram, clock);

  const token = await runTokenAlerts(deps, sender, sessions, now);
  const followFired = await runFollowAlerts(deps, sender, sessions, now);
  const digests = await runDigests(db, deps.siteUrl, sender, sessions, holidays, now);
  const weekendNotices = await runWeekend(deps, sender, holidays, now);
  const walletsRefreshed = deps.wallets ? await refreshWallets(db, deps.wallets, now) : 0;
  return { ...token, expiredPending, followFired, digests, weekendNotices, walletsRefreshed };
}
