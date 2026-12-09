import type { Sql } from "@/lib/db/client";
import type { Asset } from "@/lib/domain/types";
import { TelegramError, type TelegramClient } from "@/lib/sources/telegram";
import { ALERT_COOLDOWN_MS, ALERT_SNAPSHOT_MAX_AGE_MS, alertMessage, evaluateAlerts, type AlertFire, type AlertSubject } from "./model";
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

export const MAX_SENDS_PER_RUN = 25;
export const SEND_BUDGET_MS = 15_000;

export interface AlertRunDeps {
  db: Sql;
  telegram: TelegramClient;
  subjects: Map<string, AlertSubject>;
  siteUrl: string;
  clock?: () => number;
}

export interface AlertRunResult {
  active: number;
  fired: number;
  delivered: number;
  rearmed: number;
  expiredPending: number;
}

export function subjectIndex(assets: Asset[]): Map<string, AlertSubject> {
  return new Map(
    assets.flatMap((asset) => asset.tokens.map((token) => [token.mint, { tokenSymbol: token.symbol, issuerName: token.issuerName, ticker: asset.ticker }] as const)),
  );
}

function eventOf(item: AlertFire, now: number) {
  return { alertId: item.rule.id, firedAt: now, gapPct: item.snapshot.gapPct!, snapshotObservedAt: item.snapshot.observedAt };
}

export function tradeUrl(siteUrl: string, mint: string, direction: "discount" | "premium"): string {
  return `${siteUrl}/trade/${encodeURIComponent(mint)}?side=${direction === "discount" ? "buy" : "sell"}`;
}

export async function runAlerts(deps: AlertRunDeps, now: number): Promise<AlertRunResult> {
  const { db, telegram, subjects, siteUrl, clock = Date.now } = deps;
  const expiredPending = await deleteExpiredPending(db, now);
  const rules = await loadActiveRules(db);
  if (rules.length === 0) return { active: 0, fired: 0, delivered: 0, rearmed: 0, expiredPending };

  const mints = [...new Set(rules.map((rule) => rule.mint))];
  const [snapshots, opportunities] = await Promise.all([
    loadAlertSnapshots(db, mints, now - ALERT_SNAPSHOT_MAX_AGE_MS),
    loadAlertOpportunities(db, mints),
  ]);
  const { fire, rearm } = evaluateAlerts({ rules, snapshots, opportunities, now });
  await rearmAlerts(db, rearm);

  const chatOf = new Map(rules.map((rule) => [rule.id, rule.chatId]));
  const blockedChats = new Set<number>();
  const sendsStarted = clock();
  let fired = 0;
  let delivered = 0;
  for (const item of fire.slice(0, MAX_SENDS_PER_RUN)) {
    if (clock() - sendsStarted > SEND_BUDGET_MS) break;
    const chatId = chatOf.get(item.rule.id)!;
    const subject = subjects.get(item.rule.mint);
    if (!subject || blockedChats.has(chatId)) continue;
    if (!(await claimFire(db, item.rule.id, now, ALERT_COOLDOWN_MS))) continue;
    fired++;
    try {
      await telegram.sendMessage(chatId, alertMessage(item, subject, tradeUrl(siteUrl, item.rule.mint, item.rule.direction)));
    } catch (caught) {
      const status = caught instanceof TelegramError ? caught.status : 0;
      await recordAlertEvent(db, { ...eventOf(item, now), delivered: false, error: `telegram ${status}` });
      if (caught instanceof TelegramError && caught.chatUnavailable) {
        blockedChats.add(chatId);
        await stopChat(db, chatId);
        continue;
      }
      await releaseFire(db, item.rule.id, item.rule.lastFiredAt);
      break;
    }
    delivered++;
    await recordAlertEvent(db, { ...eventOf(item, now), delivered: true, error: null });
  }
  return { active: rules.length, fired, delivered, rearmed: rearm.length, expiredPending };
}
