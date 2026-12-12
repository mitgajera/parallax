import { createHmac, timingSafeEqual } from "node:crypto";
import type { Sql } from "@/lib/db/client";
import type { AssetClass, DriftReason } from "@/lib/domain/types";
import { liveVerdict, type LiveSessions } from "@/lib/live-verdict";
import { MAX_FOLLOWS } from "./model";
import { DEFAULT_TIME_ZONE, type ChatRule, type CompanyToken, type FollowDirection, type FollowState, type QuietHours } from "./personal";
import { hashLinkToken } from "./repo";

export interface ChatPrefs {
  chatId: number;
  thresholdBps: number;
  direction: FollowDirection;
  digest: boolean;
  weekend: boolean;
  wallet: string | null;
  walletCheckedAt: number | null;
  walletVerified: boolean;
  quiet: QuietHours | null;
  timeZone: string;
  followed: string[];
  held: string[];
  chatName: string | null;
}

interface ChatRecord {
  chat_id: string;
  threshold_bps: number;
  direction: FollowDirection;
  digest: boolean;
  weekend: boolean;
  wallet: string | null;
  wallet_checked_at: Date | null;
  quiet_start: number | null;
  quiet_end: number | null;
  time_zone: string;
  chat_name: string | null;
  verified_wallet: string | null;
}

function quietOf(row: Pick<ChatRecord, "quiet_start" | "quiet_end">): QuietHours | null {
  return row.quiet_start === null || row.quiet_end === null ? null : { start: row.quiet_start, end: row.quiet_end };
}

async function prefsOf(db: Sql, row: ChatRecord): Promise<ChatPrefs> {
  const follows = await db<{ rwa_id: string; followed: boolean; held: boolean }[]>`
    SELECT rwa_id, followed, held FROM alert_follows WHERE chat_id = ${row.chat_id} ORDER BY rwa_id`;
  return {
    chatId: Number(row.chat_id),
    thresholdBps: row.threshold_bps,
    direction: row.direction,
    digest: row.digest,
    weekend: row.weekend,
    wallet: row.wallet,
    walletCheckedAt: row.wallet_checked_at?.getTime() ?? null,
    walletVerified: row.verified_wallet !== null && row.verified_wallet === row.wallet,
    quiet: quietOf(row),
    timeZone: row.time_zone,
    followed: follows.filter((f) => f.followed).map((f) => f.rwa_id),
    held: follows.filter((f) => f.held).map((f) => f.rwa_id),
    chatName: row.chat_name,
  };
}

export async function getChatPrefs(db: Sql, chatId: number): Promise<ChatPrefs | null> {
  const [row] = await db<ChatRecord[]>`
    SELECT chat_id, threshold_bps, direction, digest, weekend, wallet, wallet_checked_at, quiet_start, quiet_end, time_zone, chat_name, verified_wallet
    FROM alert_chats WHERE chat_id = ${chatId}`;
  return row ? prefsOf(db, row) : null;
}

export async function getPrefsByUser(db: Sql, privyUserId: string): Promise<ChatPrefs | null> {
  const [row] = await db<ChatRecord[]>`
    SELECT chat_id, threshold_bps, direction, digest, weekend, wallet, wallet_checked_at, quiet_start, quiet_end, time_zone, chat_name, verified_wallet
    FROM alert_chats WHERE privy_user_id = ${privyUserId}`;
  return row ? prefsOf(db, row) : null;
}

export async function ensureChat(db: Sql, chatId: number): Promise<void> {
  await db`INSERT INTO alert_chats (chat_id) VALUES (${chatId}) ON CONFLICT (chat_id) DO NOTHING`;
}

export interface ChatPatch {
  thresholdBps?: number;
  direction?: FollowDirection;
  digest?: boolean;
  weekend?: boolean;
  quiet?: QuietHours | null;
  timeZone?: string;
}

export async function updateChat(db: Sql, chatId: number, patch: ChatPatch): Promise<void> {
  await ensureChat(db, chatId);
  const values: Record<string, unknown> = { updated_at: new Date() };
  if (patch.thresholdBps !== undefined) values.threshold_bps = patch.thresholdBps;
  if (patch.direction !== undefined) values.direction = patch.direction;
  if (patch.digest !== undefined) values.digest = patch.digest;
  if (patch.weekend !== undefined) values.weekend = patch.weekend;
  if (patch.quiet !== undefined) {
    values.quiet_start = patch.quiet?.start ?? null;
    values.quiet_end = patch.quiet?.end ?? null;
  }
  if (patch.timeZone !== undefined) values.time_zone = patch.timeZone;
  await db`UPDATE alert_chats SET ${db(values)} WHERE chat_id = ${chatId}`;
}

export type FollowResult = "added" | "already" | "limit";

export async function followCompany(db: Sql, chatId: number, rwaId: string): Promise<FollowResult> {
  return db.begin(async (tx) => {
    await tx`INSERT INTO alert_chats (chat_id) VALUES (${chatId}) ON CONFLICT (chat_id) DO NOTHING`;
    await tx`SELECT 1 FROM alert_chats WHERE chat_id = ${chatId} FOR UPDATE`;
    const [existing] = await tx<{ followed: boolean }[]>`SELECT followed FROM alert_follows WHERE chat_id = ${chatId} AND rwa_id = ${rwaId}`;
    if (existing?.followed) return "already" as const;
    const [{ count }] = await tx<{ count: string }[]>`SELECT count(*) FROM alert_follows WHERE chat_id = ${chatId} AND followed`;
    if (Number(count) >= MAX_FOLLOWS) return "limit" as const;
    await tx`
      INSERT INTO alert_follows (chat_id, rwa_id, followed) VALUES (${chatId}, ${rwaId}, true)
      ON CONFLICT (chat_id, rwa_id) DO UPDATE SET followed = true`;
    return "added" as const;
  });
}

export async function unfollowCompany(db: Sql, chatId: number, rwaId: string): Promise<boolean> {
  return db.begin(async (tx) => {
    const rows = await tx`UPDATE alert_follows SET followed = false WHERE chat_id = ${chatId} AND rwa_id = ${rwaId} AND followed AND held RETURNING 1`;
    const deleted = await tx`DELETE FROM alert_follows WHERE chat_id = ${chatId} AND rwa_id = ${rwaId} AND followed AND NOT held RETURNING 1`;
    return rows.length + deleted.length > 0;
  });
}

export async function setWallet(db: Sql, chatId: number, wallet: string | null): Promise<void> {
  await db.begin(async (tx) => {
    await tx`INSERT INTO alert_chats (chat_id) VALUES (${chatId}) ON CONFLICT (chat_id) DO NOTHING`;
    await tx`UPDATE alert_chats SET wallet = ${wallet}, wallet_checked_at = NULL, updated_at = now() WHERE chat_id = ${chatId}`;
    await tx`DELETE FROM alert_follows WHERE chat_id = ${chatId} AND held AND NOT followed`;
    await tx`UPDATE alert_follows SET held = false WHERE chat_id = ${chatId} AND held`;
  });
}

export async function syncHeld(db: Sql, chatId: number, wallet: string, rwaIds: string[], now: number): Promise<boolean> {
  return db.begin(async (tx) => {
    const [owner] = await tx`SELECT 1 FROM alert_chats WHERE chat_id = ${chatId} AND wallet = ${wallet} FOR UPDATE`;
    if (!owner) return false;
    await tx`DELETE FROM alert_follows WHERE chat_id = ${chatId} AND held AND NOT followed AND NOT (rwa_id = ANY(${rwaIds}))`;
    await tx`UPDATE alert_follows SET held = false WHERE chat_id = ${chatId} AND held AND NOT (rwa_id = ANY(${rwaIds}))`;
    await tx`
      INSERT INTO alert_follows (chat_id, rwa_id, held)
      SELECT ${chatId}, rwa_id, true FROM assets WHERE rwa_id = ANY(${rwaIds})
      ON CONFLICT (chat_id, rwa_id) DO UPDATE SET held = true`;
    await tx`UPDATE alert_chats SET wallet_checked_at = ${new Date(now)} WHERE chat_id = ${chatId}`;
    return true;
  });
}

export async function staleWallets(db: Sql, olderThan: number, limit: number): Promise<{ chatId: number; wallet: string }[]> {
  const rows = await db<{ chat_id: string; wallet: string }[]>`
    SELECT chat_id, wallet FROM alert_chats
    WHERE wallet IS NOT NULL AND (wallet_checked_at IS NULL OR wallet_checked_at < ${new Date(olderThan)})
    ORDER BY wallet_checked_at NULLS FIRST LIMIT ${limit}`;
  return rows.map((row) => ({ chatId: Number(row.chat_id), wallet: row.wallet }));
}

export async function deleteChat(db: Sql, chatId: number): Promise<{ prefs: boolean; alerts: number }> {
  return db.begin(async (tx) => {
    const prefs = await tx`DELETE FROM alert_chats WHERE chat_id = ${chatId} RETURNING 1`;
    const alerts = await tx`DELETE FROM alerts WHERE chat_id = ${chatId} RETURNING 1`;
    return { prefs: prefs.length > 0, alerts: alerts.length };
  });
}

export const SETUP_TTL_MS = 10 * 60 * 1000;
export const LINK_CODE_TTL_MS = 10 * 60 * 1000;
export const MAX_CODE_ATTEMPTS = 5;
const ACCOUNT_LOCK_SPACE = 7007;

export interface NewSetup {
  rwaIds: string[];
  wallet: string | null;
  thresholdBps: number;
  direction: FollowDirection;
  digest: boolean;
  weekend: boolean;
}

export function linkCodeHash(secret: string, setupId: string, chatId: number, code: string): string {
  return createHmac("sha256", secret).update(`link-code:${setupId}:${chatId}:${code}`).digest("hex");
}

export async function createSetup(db: Sql, setup: NewSetup, linkToken: string, privyUserId: string, creatorHash: string, now: number): Promise<void> {
  await db`
    INSERT INTO alert_setups (link_token_hash, privy_user_id, creator_hash, rwa_ids, wallet, threshold_bps, direction, digest, weekend, created_at, expires_at)
    VALUES (${hashLinkToken(linkToken)}, ${privyUserId}, ${creatorHash}, ${setup.rwaIds}, ${setup.wallet}, ${setup.thresholdBps},
      ${setup.direction}, ${setup.digest}, ${setup.weekend}, ${new Date(now)}, ${new Date(now + SETUP_TTL_MS)})
    ON CONFLICT (privy_user_id) DO UPDATE SET link_token_hash = EXCLUDED.link_token_hash, creator_hash = EXCLUDED.creator_hash, rwa_ids = EXCLUDED.rwa_ids,
      wallet = EXCLUDED.wallet, threshold_bps = EXCLUDED.threshold_bps, direction = EXCLUDED.direction, digest = EXCLUDED.digest, weekend = EXCLUDED.weekend,
      created_at = EXCLUDED.created_at, expires_at = EXCLUDED.expires_at, pending_chat_id = NULL, pending_chat_name = NULL, code_hash = NULL,
      code_expires_at = NULL, code_attempts = 0`;
}

export async function countSetups(db: Sql, creatorHash: string, now: number): Promise<{ total: number; mine: number }> {
  const [row] = await db<{ total: string; mine: string }[]>`
    SELECT count(*) AS total, count(*) FILTER (WHERE creator_hash = ${creatorHash}) AS mine
    FROM alert_setups WHERE expires_at > ${new Date(now)}`;
  return { total: Number(row.total), mine: Number(row.mine) };
}

export async function deleteExpiredSetups(db: Sql, now: number): Promise<number> {
  const rows = await db`DELETE FROM alert_setups WHERE expires_at <= ${new Date(now)} RETURNING 1`;
  return rows.length;
}

export async function pendingSetup(db: Sql, privyUserId: string, now: number): Promise<{ telegram: string | null; awaitingCode: boolean } | null> {
  const [row] = await db<{ pending_chat_name: string | null; open: boolean }[]>`
    SELECT pending_chat_name, (code_expires_at > ${new Date(now)} AND code_attempts < ${MAX_CODE_ATTEMPTS}) IS TRUE AS open
    FROM alert_setups WHERE privy_user_id = ${privyUserId} AND expires_at > ${new Date(now)}`;
  if (!row) return null;
  return row.open ? { telegram: row.pending_chat_name, awaitingCode: true } : { telegram: null, awaitingCode: false };
}

export type StartResult = { status: "invalid" } | { status: "chat_taken" } | { status: "code" };

export async function startSetup(db: Sql, linkToken: string, chatId: number, chatName: string | null, code: string, secret: string, now: number): Promise<StartResult> {
  return db.begin(async (tx): Promise<StartResult> => {
    const [setup] = await tx<{ id: string; privy_user_id: string }[]>`
      SELECT id, privy_user_id FROM alert_setups
      WHERE link_token_hash = ${hashLinkToken(linkToken)} AND created_at > ${new Date(now - SETUP_TTL_MS)} AND expires_at > ${new Date(now)}
      FOR UPDATE`;
    if (!setup) return { status: "invalid" };
    const [chat] = await tx<{ privy_user_id: string | null }[]>`SELECT privy_user_id FROM alert_chats WHERE chat_id = ${chatId}`;
    if (chat?.privy_user_id && chat.privy_user_id !== setup.privy_user_id) return { status: "chat_taken" };
    const codeExpiresAt = new Date(now + LINK_CODE_TTL_MS);
    await tx`
      UPDATE alert_setups SET pending_chat_id = ${chatId}, pending_chat_name = ${chatName}, code_hash = ${linkCodeHash(secret, setup.id, chatId, code)},
        code_expires_at = ${codeExpiresAt}, expires_at = GREATEST(expires_at, ${codeExpiresAt})
      WHERE id = ${setup.id}`;
    return { status: "code" };
  });
}

export type ConfirmResult =
  | { status: "none" }
  | { status: "expired" }
  | { status: "locked" }
  | { status: "wrong"; remaining: number }
  | { status: "chat_taken" }
  | { status: "linked"; chatId: number; setup: NewSetup; movedFrom: number | null };

interface SetupRecord {
  id: string;
  rwa_ids: string[];
  wallet: string | null;
  threshold_bps: number;
  direction: FollowDirection;
  digest: boolean;
  weekend: boolean;
  pending_chat_id: string;
  pending_chat_name: string | null;
  code_hash: string;
  code_expires_at: Date;
  code_attempts: number;
}

interface CarriedRecord {
  chat_id: string;
  quiet_start: number | null;
  quiet_end: number | null;
  time_zone: string;
  last_digest_open_at: Date | null;
  last_weekend_locked_at: Date | null;
  last_weekend_scored_at: Date | null;
}

function sameHash(expected: string, actual: string): boolean {
  const a = Buffer.from(expected, "hex");
  const b = Buffer.from(actual, "hex");
  return a.length === b.length && timingSafeEqual(a, b);
}

export async function confirmSetup(db: Sql, privyUserId: string, code: string, secret: string, now: number): Promise<ConfirmResult> {
  return db.begin(async (tx): Promise<ConfirmResult> => {
    await tx`SELECT pg_advisory_xact_lock(${ACCOUNT_LOCK_SPACE}::int, hashtext(${privyUserId}))`;
    const [setup] = await tx<SetupRecord[]>`
      SELECT id, rwa_ids, wallet, threshold_bps, direction, digest, weekend, pending_chat_id, pending_chat_name, code_hash, code_expires_at, code_attempts
      FROM alert_setups WHERE privy_user_id = ${privyUserId} AND pending_chat_id IS NOT NULL
      FOR UPDATE`;
    if (!setup) return { status: "none" };
    if (setup.code_expires_at.getTime() <= now) return { status: "expired" };
    if (setup.code_attempts >= MAX_CODE_ATTEMPTS) return { status: "locked" };
    const chatId = Number(setup.pending_chat_id);
    if (!sameHash(setup.code_hash, linkCodeHash(secret, setup.id, chatId, code))) {
      await tx`UPDATE alert_setups SET code_attempts = code_attempts + 1 WHERE id = ${setup.id}`;
      const remaining = MAX_CODE_ATTEMPTS - setup.code_attempts - 1;
      return remaining > 0 ? { status: "wrong", remaining } : { status: "locked" };
    }

    await tx`SELECT pg_advisory_xact_lock(${chatId}::bigint)`;
    const [current] = await tx<{ privy_user_id: string | null }[]>`SELECT privy_user_id FROM alert_chats WHERE chat_id = ${chatId} FOR UPDATE`;
    if (current?.privy_user_id && current.privy_user_id !== privyUserId) return { status: "chat_taken" };
    const [previous] = await tx<CarriedRecord[]>`
      SELECT chat_id, quiet_start, quiet_end, time_zone, last_digest_open_at, last_weekend_locked_at, last_weekend_scored_at
      FROM alert_chats WHERE privy_user_id = ${privyUserId} AND chat_id <> ${chatId} FOR UPDATE`;

    await tx`DELETE FROM alert_setups WHERE id = ${setup.id}`;
    if (previous) await tx`DELETE FROM alert_chats WHERE chat_id = ${previous.chat_id}`;
    await tx`
      INSERT INTO alert_chats (chat_id, threshold_bps, direction, digest, weekend, wallet, privy_user_id, chat_name)
      VALUES (${chatId}, ${setup.threshold_bps}, ${setup.direction}, ${setup.digest}, ${setup.weekend}, ${setup.wallet}, ${privyUserId}, ${setup.pending_chat_name})
      ON CONFLICT (chat_id) DO UPDATE SET threshold_bps = EXCLUDED.threshold_bps, direction = EXCLUDED.direction, digest = EXCLUDED.digest,
        weekend = EXCLUDED.weekend, wallet = EXCLUDED.wallet, wallet_checked_at = NULL, privy_user_id = EXCLUDED.privy_user_id,
        chat_name = EXCLUDED.chat_name, updated_at = now()`;
    if (previous) {
      await tx`
        UPDATE alert_chats SET quiet_start = ${previous.quiet_start}, quiet_end = ${previous.quiet_end}, time_zone = ${previous.time_zone},
          last_digest_open_at = ${previous.last_digest_open_at}, last_weekend_locked_at = ${previous.last_weekend_locked_at},
          last_weekend_scored_at = ${previous.last_weekend_scored_at}
        WHERE chat_id = ${chatId}`;
    }
    await tx`DELETE FROM alert_follows WHERE chat_id = ${chatId}`;
    await tx`
      INSERT INTO alert_follows (chat_id, rwa_id, followed)
      SELECT ${chatId}, rwa_id, true FROM assets WHERE rwa_id = ANY(${setup.rwa_ids}) LIMIT ${MAX_FOLLOWS}`;
    return {
      status: "linked",
      chatId,
      setup: {
        rwaIds: setup.rwa_ids,
        wallet: setup.wallet,
        thresholdBps: setup.threshold_bps,
        direction: setup.direction,
        digest: setup.digest,
        weekend: setup.weekend,
      },
      movedFrom: previous ? Number(previous.chat_id) : null,
    };
  });
}

export async function forgetByUser(db: Sql, privyUserId: string, scope: "wallet" | "all"): Promise<boolean> {
  return db.begin(async (tx) => {
    let pending = 0;
    if (scope === "all") {
      pending += (await tx`DELETE FROM alert_setups WHERE privy_user_id = ${privyUserId} RETURNING 1`).length;
    } else {
      pending += (await tx`UPDATE alert_setups SET wallet = NULL WHERE privy_user_id = ${privyUserId} AND wallet IS NOT NULL AND cardinality(rwa_ids) > 0 RETURNING 1`).length;
      pending += (await tx`DELETE FROM alert_setups WHERE privy_user_id = ${privyUserId} AND wallet IS NOT NULL RETURNING 1`).length;
    }
    const [chat] = await tx<{ chat_id: string }[]>`SELECT chat_id FROM alert_chats WHERE privy_user_id = ${privyUserId} FOR UPDATE`;
    if (!chat) return pending > 0;
    if (scope === "all") {
      await tx`DELETE FROM alert_chats WHERE chat_id = ${chat.chat_id}`;
      await tx`DELETE FROM alerts WHERE chat_id = ${chat.chat_id}`;
    } else {
      await tx`UPDATE alert_chats SET wallet = NULL, wallet_checked_at = NULL, updated_at = now() WHERE chat_id = ${chat.chat_id}`;
      await tx`DELETE FROM alert_follows WHERE chat_id = ${chat.chat_id} AND held AND NOT followed`;
      await tx`UPDATE alert_follows SET held = false WHERE chat_id = ${chat.chat_id} AND held`;
    }
    return true;
  });
}

export async function loadFollowRules(db: Sql): Promise<{ chats: Map<number, ChatRule>; follows: FollowState[] }> {
  const rows = await db<(Pick<ChatRecord, "chat_id" | "threshold_bps" | "direction" | "quiet_start" | "quiet_end" | "time_zone"> & { rwa_id: string; armed: boolean; last_fired_at: Date | null })[]>`
    SELECT c.chat_id, c.threshold_bps, c.direction, c.quiet_start, c.quiet_end, c.time_zone, f.rwa_id, f.armed, f.last_fired_at
    FROM alert_follows f JOIN alert_chats c ON c.chat_id = f.chat_id
    ORDER BY c.chat_id, f.rwa_id`;
  const chats = new Map<number, ChatRule>();
  const follows: FollowState[] = [];
  for (const row of rows) {
    const chatId = Number(row.chat_id);
    if (!chats.has(chatId)) chats.set(chatId, { chatId, thresholdBps: row.threshold_bps, direction: row.direction, quiet: quietOf(row), timeZone: row.time_zone });
    follows.push({ chatId, rwaId: row.rwa_id, armed: row.armed, lastFiredAt: row.last_fired_at?.getTime() ?? null });
  }
  return { chats, follows };
}

interface CompanyTokenRecord {
  mint: string;
  rwa_id: string;
  ticker: string;
  name: string;
  asset_class: AssetClass;
  symbol: string;
  issuer_name: string;
  gap_pct: number | null;
  verdict: "premium" | "drift" | null;
  drift_reason: DriftReason | null;
  liquidity_usd: number | null;
  token_price_usd: number;
  reference_price: number | null;
  reference_observed_at: Date | null;
  observed_at: Date;
}

export async function loadCompanyTokens(db: Sql, rwaIds: string[], since: number, sessions: LiveSessions | null, now: number): Promise<Map<string, CompanyToken[]>> {
  const result = new Map<string, CompanyToken[]>();
  if (rwaIds.length === 0) return result;
  const rows = await db<CompanyTokenRecord[]>`
    SELECT DISTINCT ON (s.mint) s.mint, s.rwa_id, a.ticker, a.name, a.asset_class, t.symbol, t.issuer_name, s.gap_pct, s.verdict, s.drift_reason,
      s.liquidity_usd, s.token_price_usd, s.reference_price, s.reference_observed_at, s.observed_at
    FROM snapshots s
    JOIN asset_tokens t ON t.mint = s.mint
    JOIN assets a ON a.rwa_id = s.rwa_id
    WHERE s.rwa_id = ANY(${rwaIds}) AND s.observed_at >= ${new Date(since)}
    ORDER BY s.mint, s.observed_at DESC`;
  for (const row of rows) {
    const live = liveVerdict(
      { observedAt: row.observed_at.getTime(), referenceObservedAt: row.reference_observed_at?.getTime() ?? null, verdict: row.verdict, driftReason: row.drift_reason },
      row.asset_class,
      sessions,
      now,
    );
    const session = sessions ? (row.asset_class === "commodity" ? sessions.commodities : sessions.equities).session : null;
    const token: CompanyToken = {
      mint: row.mint,
      rwaId: row.rwa_id,
      ticker: row.ticker,
      name: row.name,
      assetClass: row.asset_class,
      tokenSymbol: row.symbol,
      issuerName: row.issuer_name,
      gapPct: row.gap_pct,
      verdict: live.verdict,
      driftReason: live.driftReason,
      marketOpen: session === "open",
      liquidityUsd: row.liquidity_usd,
      tokenPriceUsd: row.token_price_usd,
      referencePrice: row.reference_price,
      observedAt: row.observed_at.getTime(),
    };
    const list = result.get(row.rwa_id);
    if (list) list.push(token);
    else result.set(row.rwa_id, [token]);
  }
  return result;
}

export async function claimFollowFire(db: Sql, follow: FollowState, now: number, cooldownMs: number): Promise<boolean> {
  const rows = await db`
    UPDATE alert_follows SET armed = false, last_fired_at = ${new Date(now)}
    WHERE chat_id = ${follow.chatId} AND rwa_id = ${follow.rwaId} AND armed
      AND (last_fired_at IS NULL OR last_fired_at <= ${new Date(now - cooldownMs)})
    RETURNING 1`;
  return rows.length > 0;
}

export async function releaseFollowFire(db: Sql, follow: FollowState): Promise<void> {
  await db`
    UPDATE alert_follows SET armed = true, last_fired_at = ${follow.lastFiredAt === null ? null : new Date(follow.lastFiredAt)}
    WHERE chat_id = ${follow.chatId} AND rwa_id = ${follow.rwaId}`;
}

export async function rearmFollows(db: Sql, follows: FollowState[]): Promise<void> {
  for (const follow of follows) await db`UPDATE alert_follows SET armed = true WHERE chat_id = ${follow.chatId} AND rwa_id = ${follow.rwaId}`;
}

export interface NoticeChat {
  chatId: number;
  rwaIds: string[];
  quiet: QuietHours | null;
  timeZone: string;
  previous: number | null;
}

type NoticeColumn = "last_digest_open_at" | "last_weekend_locked_at" | "last_weekend_scored_at";
const NOTICE_FLAG: Record<NoticeColumn, "digest" | "weekend"> = {
  last_digest_open_at: "digest",
  last_weekend_locked_at: "weekend",
  last_weekend_scored_at: "weekend",
};

export async function noticeChats(db: Sql, column: NoticeColumn, key: number, limit: number, after: number | null = null): Promise<NoticeChat[]> {
  const rows = await db<(Pick<ChatRecord, "chat_id" | "quiet_start" | "quiet_end" | "time_zone"> & { previous: Date | null; rwa_ids: string[] })[]>`
    SELECT c.chat_id, c.quiet_start, c.quiet_end, c.time_zone, c.${db(column)} AS previous,
      COALESCE(array_agg(f.rwa_id ORDER BY f.rwa_id) FILTER (WHERE f.rwa_id IS NOT NULL), '{}') AS rwa_ids
    FROM alert_chats c LEFT JOIN alert_follows f ON f.chat_id = c.chat_id
    WHERE c.${db(NOTICE_FLAG[column])} AND (c.${db(column)} IS NULL OR c.${db(column)} < ${new Date(key)})
      ${after === null ? db`` : db`AND c.chat_id > ${after}`}
    GROUP BY c.chat_id ORDER BY c.chat_id LIMIT ${limit}`;
  return rows.map((row) => ({
    chatId: Number(row.chat_id),
    rwaIds: row.rwa_ids,
    quiet: quietOf(row),
    timeZone: row.time_zone ?? DEFAULT_TIME_ZONE,
    previous: row.previous?.getTime() ?? null,
  }));
}

export async function claimNotice(db: Sql, column: NoticeColumn, chatId: number, key: number): Promise<boolean> {
  const rows = await db`
    UPDATE alert_chats SET ${db(column)} = ${new Date(key)}
    WHERE chat_id = ${chatId} AND (${db(column)} IS NULL OR ${db(column)} < ${new Date(key)}) RETURNING 1`;
  return rows.length > 0;
}

export async function releaseNotice(db: Sql, column: NoticeColumn, chatId: number, previous: number | null): Promise<void> {
  await db`UPDATE alert_chats SET ${db(column)} = ${previous === null ? null : new Date(previous)} WHERE chat_id = ${chatId}`;
}

export async function forgetChatPrefs(db: Sql, chatId: number): Promise<void> {
  await db`DELETE FROM alert_chats WHERE chat_id = ${chatId}`;
}

export async function companyTickers(db: Sql, rwaIds: string[]): Promise<Map<string, string>> {
  if (rwaIds.length === 0) return new Map();
  const rows = await db<{ rwa_id: string; ticker: string }[]>`SELECT rwa_id, ticker FROM assets WHERE rwa_id = ANY(${rwaIds})`;
  return new Map(rows.map((row) => [row.rwa_id, row.ticker]));
}

export async function tokenCompanies(db: Sql, mints: string[]): Promise<Map<string, { rwaId: string; ticker: string; tokenSymbol: string }>> {
  if (mints.length === 0) return new Map();
  const rows = await db<{ mint: string; rwa_id: string; ticker: string; symbol: string }[]>`
    SELECT t.mint, t.rwa_id, a.ticker, t.symbol FROM asset_tokens t JOIN assets a ON a.rwa_id = t.rwa_id WHERE t.mint = ANY(${mints})`;
  return new Map(rows.map((row) => [row.mint, { rwaId: row.rwa_id, ticker: row.ticker, tokenSymbol: row.symbol }]));
}

export async function confirmedCommitPayload(db: Sql, closeAt: number): Promise<string | null> {
  const [row] = await db<{ payload: string }[]>`SELECT payload FROM weekend_commits WHERE close_at = ${new Date(closeAt)} AND status = 'confirmed'`;
  return row?.payload ?? null;
}

export async function muteChat(db: Sql, chatId: number, now: number): Promise<number> {
  const at = new Date(now);
  return db.begin(async (tx) => {
    const alerts = await tx`UPDATE alerts SET last_fired_at = GREATEST(last_fired_at, ${at}) WHERE chat_id = ${chatId} AND status = 'active' RETURNING 1`;
    const follows = await tx`UPDATE alert_follows SET last_fired_at = GREATEST(last_fired_at, ${at}) WHERE chat_id = ${chatId} RETURNING 1`;
    return alerts.length + follows.length;
  });
}
