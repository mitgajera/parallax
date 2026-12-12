import { createHash } from "node:crypto";
import type { Sql } from "@/lib/db/client";
import type { AssetClass, DriftReason } from "@/lib/domain/types";
import { liveVerdict, type LiveSessions } from "@/lib/live-verdict";
import { MAX_ACTIVE_ALERTS_PER_CHAT, type AlertDirection, type AlertOpportunity, type AlertRule, type AlertSnapshot } from "./model";

export const PENDING_TTL_MS = 30 * 60 * 1000;

export function hashLinkToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export interface NewAlert {
  mint: string;
  direction: AlertDirection;
  thresholdPct: number;
  minSizeUsd: number;
  tradeSizeUsd: number | null;
}

export interface StoredAlert extends NewAlert {
  id: number;
  status: "pending" | "active" | "stopped";
}

interface AlertRecord {
  id: string;
  mint: string;
  direction: AlertDirection;
  threshold_pct: number;
  min_size_usd: number;
  trade_size_usd: number | null;
  status: "pending" | "active" | "stopped";
  armed: boolean;
  last_fired_at: Date | null;
}

function toStored(row: AlertRecord): StoredAlert {
  return { id: Number(row.id), mint: row.mint, direction: row.direction, thresholdPct: row.threshold_pct, minSizeUsd: row.min_size_usd, tradeSizeUsd: row.trade_size_usd, status: row.status };
}

export async function createPendingAlert(db: Sql, alert: NewAlert, linkToken: string, now: number, creatorHash: string | null = null): Promise<number> {
  const [row] = await db<{ id: string }[]>`
    INSERT INTO alerts (mint, direction, threshold_pct, min_size_usd, trade_size_usd, status, link_token_hash, creator_hash, expires_at, created_at)
    VALUES (${alert.mint}, ${alert.direction}, ${alert.thresholdPct}, ${alert.minSizeUsd}, ${alert.tradeSizeUsd}, 'pending', ${hashLinkToken(linkToken)}, ${creatorHash},
      ${new Date(now + PENDING_TTL_MS)}, ${new Date(now)})
    RETURNING id`;
  return Number(row.id);
}

export type ActivationResult = { status: "activated"; alert: StoredAlert } | { status: "invalid" } | { status: "limit" };

export async function activateAlert(db: Sql, linkToken: string, chatId: number, now: number): Promise<ActivationResult> {
  return db.begin(async (tx) => {
    const [pending] = await tx<{ id: string }[]>`
      SELECT id FROM alerts
      WHERE link_token_hash = ${hashLinkToken(linkToken)} AND status = 'pending' AND expires_at > ${new Date(now)}
      FOR UPDATE`;
    if (!pending) return { status: "invalid" } as const;
    await tx`SELECT pg_advisory_xact_lock(${chatId}::bigint)`;
    const [{ count }] = await tx<{ count: string }[]>`SELECT count(*) FROM alerts WHERE chat_id = ${chatId} AND status = 'active'`;
    if (Number(count) >= MAX_ACTIVE_ALERTS_PER_CHAT) return { status: "limit" } as const;
    const [row] = await tx<AlertRecord[]>`
      UPDATE alerts SET status = 'active', chat_id = ${chatId}, activated_at = ${new Date(now)}, link_token_hash = NULL, creator_hash = NULL, expires_at = NULL
      WHERE id = ${pending.id}
      RETURNING id, mint, direction, threshold_pct, min_size_usd, trade_size_usd, status, armed, last_fired_at`;
    return { status: "activated", alert: toStored(row) } as const;
  });
}

export async function countPending(db: Sql, creatorHash: string, now: number): Promise<{ total: number; mine: number }> {
  const [row] = await db<{ total: string; mine: string }[]>`
    SELECT count(*) AS total, count(*) FILTER (WHERE creator_hash = ${creatorHash}) AS mine
    FROM alerts WHERE status = 'pending' AND expires_at > ${new Date(now)}`;
  return { total: Number(row.total), mine: Number(row.mine) };
}

export async function listChatAlerts(db: Sql, chatId: number): Promise<StoredAlert[]> {
  const rows = await db<AlertRecord[]>`
    SELECT id, mint, direction, threshold_pct, min_size_usd, trade_size_usd, status, armed, last_fired_at
    FROM alerts WHERE chat_id = ${chatId} AND status = 'active' ORDER BY id`;
  return rows.map(toStored);
}

export async function stopChatAlert(db: Sql, chatId: number, id: number): Promise<boolean> {
  const rows = await db`UPDATE alerts SET status = 'stopped' WHERE id = ${id} AND chat_id = ${chatId} AND status = 'active' RETURNING id`;
  return rows.length > 0;
}

export async function stopAllChatAlerts(db: Sql, chatId: number): Promise<number> {
  const rows = await db`UPDATE alerts SET status = 'stopped' WHERE chat_id = ${chatId} AND status = 'active' RETURNING id`;
  return rows.length;
}

export async function loadActiveRules(db: Sql): Promise<(AlertRule & { chatId: number })[]> {
  const rows = await db<(AlertRecord & { chat_id: string })[]>`
    SELECT id, mint, direction, threshold_pct, min_size_usd, trade_size_usd, status, armed, last_fired_at, chat_id
    FROM alerts WHERE status = 'active' ORDER BY id`;
  return rows.map((row) => ({
    id: Number(row.id),
    mint: row.mint,
    direction: row.direction,
    thresholdPct: row.threshold_pct,
    minSizeUsd: row.min_size_usd,
    tradeSizeUsd: row.trade_size_usd,
    armed: row.armed,
    lastFiredAt: row.last_fired_at?.getTime() ?? null,
    chatId: Number(row.chat_id),
  }));
}

interface SnapshotRecord {
  mint: string;
  gap_pct: number | null;
  verdict: "premium" | "drift" | null;
  drift_reason: DriftReason | null;
  asset_class: AssetClass;
  token_price_usd: number;
  liquidity_usd: number | null;
  reference_price: number | null;
  reference_observed_at: Date | null;
  observed_at: Date;
}

export async function loadAlertSnapshots(db: Sql, mints: string[], since: number, sessions: LiveSessions | null, now: number): Promise<Map<string, AlertSnapshot>> {
  if (mints.length === 0) return new Map();
  const rows = await db<SnapshotRecord[]>`
    SELECT DISTINCT ON (s.mint) s.mint, s.gap_pct, s.verdict, s.drift_reason, a.asset_class, s.token_price_usd, s.reference_price, s.liquidity_usd,
      s.reference_observed_at, s.observed_at
    FROM snapshots s JOIN assets a ON a.rwa_id = s.rwa_id
    WHERE s.mint = ANY(${mints}) AND s.observed_at >= ${new Date(since)}
    ORDER BY s.mint, s.observed_at DESC`;
  return new Map(
    rows.map((row) => {
      const session = sessions ? (row.asset_class === "commodity" ? sessions.commodities : sessions.equities).session : null;
      const live = liveVerdict(
        { observedAt: row.observed_at.getTime(), referenceObservedAt: row.reference_observed_at?.getTime() ?? null, verdict: row.verdict, driftReason: row.drift_reason },
        row.asset_class,
        sessions,
        now,
      );
      return [
        row.mint,
        {
          mint: row.mint,
          gapPct: row.gap_pct,
          verdict: live.verdict,
          marketOpen: session === "open",
          tokenPriceUsd: row.token_price_usd,
          referencePrice: row.reference_price,
          liquidityUsd: row.liquidity_usd,
          observedAt: row.observed_at.getTime(),
        },
      ];
    }),
  );
}

export async function loadAlertOpportunities(db: Sql, mints: string[]): Promise<Map<string, AlertOpportunity>> {
  if (mints.length === 0) return new Map();
  const rows = await db<{ mint: string; side: "buy_token" | "sell_token"; max_size_usd: number | null; computed_at: Date }[]>`
    SELECT mint, side, max_size_usd, computed_at FROM opportunities WHERE mint = ANY(${mints})`;
  return new Map(rows.map((row) => [row.mint, { mint: row.mint, side: row.side, maxSizeUsd: row.max_size_usd, computedAt: row.computed_at.getTime() }]));
}

export async function claimFire(db: Sql, id: number, now: number, cooldownMs: number): Promise<boolean> {
  const rows = await db`
    UPDATE alerts SET armed = false, last_fired_at = ${new Date(now)}
    WHERE id = ${id} AND status = 'active' AND armed
      AND (last_fired_at IS NULL OR last_fired_at <= ${new Date(now - cooldownMs)})
    RETURNING id`;
  return rows.length > 0;
}

export async function releaseFire(db: Sql, id: number, previousFiredAt: number | null): Promise<void> {
  await db`UPDATE alerts SET armed = true, last_fired_at = ${previousFiredAt === null ? null : new Date(previousFiredAt)} WHERE id = ${id} AND status = 'active'`;
}

export async function rearmAlerts(db: Sql, ids: number[]): Promise<void> {
  if (ids.length === 0) return;
  await db`UPDATE alerts SET armed = true WHERE id = ANY(${ids}) AND status = 'active'`;
}

export async function recordAlertEvent(
  db: Sql,
  event: { alertId: number; firedAt: number; gapPct: number; snapshotObservedAt: number; delivered: boolean; error: string | null },
): Promise<void> {
  await db`
    INSERT INTO alert_events (alert_id, fired_at, gap_pct, snapshot_observed_at, delivered, error)
    VALUES (${event.alertId}, ${new Date(event.firedAt)}, ${event.gapPct}, ${new Date(event.snapshotObservedAt)}, ${event.delivered}, ${event.error})`;
}

export async function stopChat(db: Sql, chatId: number): Promise<void> {
  await db`UPDATE alerts SET status = 'stopped' WHERE chat_id = ${chatId} AND status = 'active'`;
}

export async function deleteExpiredPending(db: Sql, now: number): Promise<number> {
  const rows = await db`DELETE FROM alerts WHERE status = 'pending' AND expires_at <= ${new Date(now)} RETURNING id`;
  return rows.length;
}
