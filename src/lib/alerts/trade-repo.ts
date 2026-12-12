import type { Sql } from "@/lib/db/client";
import type { QuietHours } from "./personal";

export const TRADE_NOTICE_RETENTION_MS = 7 * 24 * 60 * 60 * 1000;
export const MAX_SYNCED_WALLETS = 25_000;
export const MAX_WALLET_CHATS = 1000;

export interface WalletChat {
  chatId: number;
  wallet: string;
  quiet: QuietHours | null;
  timeZone: string;
}

export async function chatsForWallets(db: Sql, wallets: string[]): Promise<WalletChat[]> {
  if (wallets.length === 0) return [];
  const rows = await db<{ chat_id: string; wallet: string; quiet_start: number | null; quiet_end: number | null; time_zone: string }[]>`
    SELECT chat_id, verified_wallet AS wallet, quiet_start, quiet_end, time_zone FROM alert_chats
    WHERE verified_wallet = ANY(${wallets}) AND verified_wallet = wallet
    ORDER BY chat_id LIMIT ${MAX_WALLET_CHATS}`;
  return rows.map((row) => ({
    chatId: Number(row.chat_id),
    wallet: row.wallet,
    quiet: row.quiet_start === null || row.quiet_end === null ? null : { start: row.quiet_start, end: row.quiet_end },
    timeZone: row.time_zone,
  }));
}

export async function claimTradeNotice(db: Sql, signature: string, chatId: number): Promise<boolean> {
  const rows = await db`INSERT INTO wallet_trade_notices (signature, chat_id) VALUES (${signature}, ${chatId}) ON CONFLICT DO NOTHING RETURNING 1`;
  return rows.length > 0;
}

export async function releaseTradeNotice(db: Sql, signature: string, chatId: number): Promise<void> {
  await db`DELETE FROM wallet_trade_notices WHERE signature = ${signature} AND chat_id = ${chatId}`;
}

export async function pruneTradeNotices(db: Sql, now: number): Promise<number> {
  const rows = await db`DELETE FROM wallet_trade_notices WHERE created_at < ${new Date(now - TRADE_NOTICE_RETENTION_MS)} RETURNING 1`;
  return rows.length;
}

export async function verifiedWallets(db: Sql, limit = MAX_SYNCED_WALLETS): Promise<string[]> {
  const rows = await db<{ wallet: string }[]>`
    SELECT DISTINCT verified_wallet AS wallet FROM alert_chats WHERE verified_wallet IS NOT NULL ORDER BY verified_wallet LIMIT ${limit}`;
  return rows.map((row) => row.wallet);
}

export interface TokenMark {
  multiplier: number | null;
  tokenPriceUsd: number;
  observedAt: number;
}

export async function latestTokenMarks(db: Sql, mints: string[]): Promise<Map<string, TokenMark>> {
  if (mints.length === 0) return new Map();
  const rows = await db<{ mint: string; multiplier: number | null; token_price_usd: number; observed_at: Date }[]>`
    SELECT DISTINCT ON (mint) mint, multiplier, token_price_usd, observed_at FROM snapshots
    WHERE mint = ANY(${mints}) AND observed_at >= now() - interval '7 days'
    ORDER BY mint, observed_at DESC`;
  return new Map(
    rows.map((row) => [
      row.mint,
      {
        multiplier: row.multiplier !== null && Number.isFinite(row.multiplier) && row.multiplier > 0 ? row.multiplier : null,
        tokenPriceUsd: row.token_price_usd,
        observedAt: row.observed_at.getTime(),
      },
    ]),
  );
}
