import { z } from "zod";
import type { Sql } from "@/lib/db/client";
import { MAX_SNAPSHOT_AGE_MS } from "@/lib/holdings/model";
import { rawToUiAmount } from "@/lib/pricing/units";
import { ADDRESS, enhancedTransactionSchema, type EnhancedTransaction } from "@/lib/sources/helius/schemas";
import { TelegramError, type TelegramClient } from "@/lib/sources/telegram";
import type { IpRateLimiter } from "@/lib/trade/rate-limit";
import { BodyError, readJsonBody } from "@/lib/trade/validate";
import { isAuthorizedWebhook } from "./bot";
import { walletTradeMessage, type TradeVerb, type WalletTradeLine } from "./format";
import type { AlertSubject } from "./model";
import { inQuietHours } from "./personal";
import { chartUrl } from "./run";
import { chatsForWallets, claimTradeNotice, latestTokenMarks, pruneTradeNotices, releaseTradeNotice, type TokenMark, type WalletChat } from "./trade-repo";

export const MAX_WEBHOOK_BYTES = 1024 * 1024;
export const MAX_TRANSACTIONS_PER_REQUEST = 100;
export const MAX_SENDS_PER_REQUEST = 20;
export const GLOBAL_TRADE_MESSAGES_PER_MINUTE = 60;
export const MIN_INBOUND_USD = 25;
export const MAX_CANDIDATE_WALLETS = 1000;
export const MAX_LINES_PER_MESSAGE = 5;
export const TRADE_MESSAGES_PER_MINUTE = 6;
export const MAX_TRADE_AGE_MS = 60 * 60 * 1000;
const PRUNE_EVERY_MS = 60 * 60 * 1000;

const payloadSchema = z.array(z.unknown()).max(5000);

export interface TradeAlertDeps {
  db: Sql;
  telegram: TelegramClient;
  subjects: Map<string, AlertSubject>;
  siteUrl: string;
  secret: string;
  chatLimiter: IpRateLimiter;
  globalLimiter: IpRateLimiter;
  now(): number;
  defer(task: () => Promise<unknown>): void;
}

export interface WalletMove {
  mint: string;
  direction: "in" | "out";
  amount: number;
}

export interface TradeRunResult {
  transactions: number;
  matched: number;
  sent: number;
  skipped: number;
}

export function isSwap(tx: EnhancedTransaction): boolean {
  return tx.type === "SWAP" || (tx.events?.swap !== undefined && tx.events?.swap !== null);
}

// Only the wallet that paid for a swap traded. Anyone else touched by it just received or sent tokens.
export function tradeVerb(swap: boolean, paidByWallet: boolean, direction: WalletMove["direction"]): TradeVerb {
  if (swap && paidByWallet) return direction === "in" ? "Bought" : "Sold";
  return direction === "in" ? "Received" : "Sent";
}

// Prefer the raw balance change (exact, unscaled) and fall back to the summed transfer amounts.
export function walletMoves(tx: EnhancedTransaction, wallet: string, tracked: (mint: string) => boolean): WalletMove[] {
  const transfers = (tx.tokenTransfers ?? []).filter((t) => tracked(t.mint) && (t.fromUserAccount === wallet || t.toUserAccount === wallet));
  const mints = [...new Set(transfers.map((t) => t.mint))];
  const changes = (tx.accountData ?? []).flatMap((entry) => entry.tokenBalanceChanges ?? []);
  const moves: WalletMove[] = [];
  for (const mint of mints) {
    const own = changes.filter((change) => change.userAccount === wallet && change.mint === mint);
    let amount: number;
    let direction: WalletMove["direction"];
    if (own.length > 0 && own.every((change) => change.rawTokenAmount.decimals === own[0].rawTokenAmount.decimals)) {
      const net = own.reduce((sum, change) => sum + BigInt(change.rawTokenAmount.tokenAmount), 0n);
      if (net === 0n) continue;
      direction = net > 0n ? "in" : "out";
      amount = rawToUiAmount(net > 0n ? net : -net, own[0].rawTokenAmount.decimals);
    } else {
      let net = 0;
      for (const t of transfers) {
        if (t.mint !== mint) continue;
        if (t.toUserAccount === wallet) net += t.tokenAmount ?? 0;
        if (t.fromUserAccount === wallet) net -= t.tokenAmount ?? 0;
      }
      if (net === 0 || !Number.isFinite(net)) continue;
      direction = net > 0 ? "in" : "out";
      amount = Math.abs(net);
    }
    moves.push({ mint, direction, amount });
  }
  return moves;
}

export function parseTransactions(body: unknown, now: number): EnhancedTransaction[] {
  const list = payloadSchema.safeParse(body);
  if (!list.success) return [];
  const result: EnhancedTransaction[] = [];
  const seen = new Set<string>();
  for (const item of list.data) {
    const tx = enhancedTransactionSchema.safeParse(item);
    if (!tx.success || (tx.data.transactionError !== undefined && tx.data.transactionError !== null)) continue;
    if (seen.has(tx.data.signature) || now - tx.data.timestamp * 1000 > MAX_TRADE_AGE_MS) continue;
    seen.add(tx.data.signature);
    result.push(tx.data);
    if (result.length >= MAX_TRANSACTIONS_PER_REQUEST) break;
  }
  return result;
}

function candidateWallets(txs: EnhancedTransaction[], tracked: (mint: string) => boolean): string[] {
  const wallets = new Set<string>();
  for (const tx of txs) {
    for (const t of tx.tokenTransfers ?? []) {
      if (!tracked(t.mint)) continue;
      for (const account of [t.fromUserAccount, t.toUserAccount]) {
        if (account && ADDRESS.test(account)) wallets.add(account);
      }
    }
  }
  return [...wallets].slice(0, MAX_CANDIDATE_WALLETS);
}

// Inbound tokens the wallet did not pay for can be unsolicited dust, so they need a fresh price and a minimum value.
export function worthAlerting(move: WalletMove, mark: TokenMark | undefined, now: number): boolean {
  if (!mark || now - mark.observedAt > MAX_SNAPSHOT_AGE_MS || !(mark.tokenPriceUsd > 0)) return false;
  return move.amount * (mark.multiplier ?? 1) * mark.tokenPriceUsd >= MIN_INBOUND_USD;
}

let lastPruneAt = 0;

async function maybePrune(db: Sql, now: number): Promise<void> {
  if (now - lastPruneAt < PRUNE_EVERY_MS) return;
  lastPruneAt = now;
  await pruneTradeNotices(db, now).catch(() => undefined);
}

function errorName(error: unknown): string {
  return error instanceof Error ? error.name : "unknown";
}

export async function processTransactions(deps: TradeAlertDeps, txs: EnhancedTransaction[]): Promise<TradeRunResult> {
  const result: TradeRunResult = { transactions: txs.length, matched: 0, sent: 0, skipped: 0 };
  const tracked = (mint: string) => deps.subjects.has(mint);
  const wallets = candidateWallets(txs, tracked);
  if (wallets.length === 0) return result;
  const chats = await chatsForWallets(deps.db, wallets);
  if (chats.length === 0) return result;
  const byWallet = new Map<string, WalletChat[]>();
  for (const chat of chats) byWallet.set(chat.wallet, [...(byWallet.get(chat.wallet) ?? []), chat]);
  const mints = [...new Set(txs.flatMap((tx) => (tx.tokenTransfers ?? []).map((t) => t.mint)).filter(tracked))];
  const marks = await latestTokenMarks(deps.db, mints).catch(() => new Map<string, TokenMark>());
  const now = deps.now();

  outer: for (const tx of txs) {
    const swap = isSwap(tx);
    for (const [wallet, walletChats] of byWallet) {
      const paidByWallet = tx.feePayer === wallet;
      const moves = walletMoves(tx, wallet, tracked).filter((move) => paidByWallet || move.direction === "out" || worthAlerting(move, marks.get(move.mint), now));
      if (moves.length === 0) continue;
      const lines: WalletTradeLine[] = moves.slice(0, MAX_LINES_PER_MESSAGE).map((move) => {
        const subject = deps.subjects.get(move.mint)!;
        const multiplier = marks.get(move.mint)?.multiplier ?? null;
        return {
          verb: tradeVerb(swap, paidByWallet, move.direction),
          amount: move.amount,
          shares: multiplier !== null ? move.amount * multiplier : null,
          tokenSymbol: subject.tokenSymbol,
          ticker: subject.ticker,
          name: subject.name,
          issuerName: subject.issuerName,
          rwaId: subject.rwaId,
        };
      });
      const message = walletTradeMessage({
        wallet,
        at: tx.timestamp * 1000,
        lines,
        txUrl: `https://solscan.io/tx/${encodeURIComponent(tx.signature)}`,
        assetUrl: (rwaId) => chartUrl(deps.siteUrl, rwaId),
      });
      for (const chat of walletChats) {
        result.matched++;
        if (result.sent >= MAX_SENDS_PER_REQUEST || inQuietHours(now, chat.quiet, chat.timeZone)) {
          result.skipped++;
          continue;
        }
        if (!(await claimTradeNotice(deps.db, tx.signature, chat.chatId))) {
          result.skipped++;
          continue;
        }
        if (!deps.globalLimiter.take("global")) {
          await releaseTradeNotice(deps.db, tx.signature, chat.chatId).catch(() => undefined);
          result.skipped++;
          break outer;
        }
        if (!deps.chatLimiter.take(String(chat.chatId))) {
          await releaseTradeNotice(deps.db, tx.signature, chat.chatId).catch(() => undefined);
          result.skipped++;
          continue;
        }
        try {
          await deps.telegram.sendMessage(chat.chatId, message.text, message.keyboard);
          result.sent++;
        } catch (error) {
          result.skipped++;
          if (!(error instanceof TelegramError && error.chatUnavailable)) await releaseTradeNotice(deps.db, tx.signature, chat.chatId).catch(() => undefined);
          console.error("wallet trade alert send failed:", { name: errorName(error), status: error instanceof TelegramError ? error.status : null });
        }
      }
    }
  }
  await maybePrune(deps.db, now);
  return result;
}

export async function handleHeliusWebhook(request: Request, deps: TradeAlertDeps): Promise<Response> {
  if (!isAuthorizedWebhook(request.headers.get("authorization"), deps.secret)) return Response.json({ error: "unauthorized" }, { status: 401 });
  let body: unknown;
  try {
    body = await readJsonBody(request, MAX_WEBHOOK_BYTES);
  } catch (error) {
    if (error instanceof BodyError) return Response.json({ error: error.message }, { status: error.status });
    throw error;
  }
  const txs = parseTransactions(body, deps.now());
  if (txs.length > 0) {
    deps.defer(() =>
      processTransactions(deps, txs).catch((error: unknown) => {
        console.error("wallet trade alerts failed:", { name: errorName(error) });
      }),
    );
  }
  return Response.json({ ok: true });
}
