import type { Sql } from "@/lib/db/client";
import { getState } from "@/lib/db/repo";
import type { MarketHoliday } from "@/lib/domain/types";
import { weekendForecastRows } from "@/lib/queries/weekend";
import { nyWallTime } from "@/lib/session/ny-time";
import { type MarketClosure, weekendClosures } from "@/lib/session/us-equity";
import type { MemoSender, SignedMemo } from "@/lib/sources/solana/memo";
import { inCommitWindow, lockAtFor, prepareCommit } from "./commit";

export const RETRY_AFTER_MS = 90 * 1000;
export const MAX_ATTEMPTS = 5;
const RECONCILE_WINDOW_MS = 14 * 24 * 60 * 60 * 1000;

export type CommitRunResult =
  | { status: "idle" }
  | { status: "empty"; closeDate: string }
  | { status: "busy"; closeDate: string }
  | { status: "confirmed"; closeDate: string; signature: string }
  | { status: "failed"; closeDate: string; error: string };

export interface CommitDeps {
  db: Sql;
  sender: MemoSender;
  site: string;
}

interface CommitRow {
  status: "sending" | "confirmed" | "failed";
  memo: string;
  signature: string | null;
  raw_transaction: string | null;
  last_valid_block_height: string | null;
  attempts: number;
}

export function activeClosure(closures: MarketClosure[], now: number): MarketClosure | null {
  return closures.find((closure) => inCommitWindow(closure, now)) ?? null;
}

async function claim(db: Sql, closure: MarketClosure, now: number): Promise<CommitRow | null> {
  const [row] = await db<CommitRow[]>`
    UPDATE weekend_commits
    SET status = 'sending', attempts = attempts + 1, last_attempt_at = ${new Date(now)}
    WHERE close_at = ${new Date(closure.closeAt)}
      AND attempts < ${MAX_ATTEMPTS}
      AND (status = 'failed' OR (status = 'sending' AND (last_attempt_at IS NULL OR last_attempt_at < ${new Date(now - RETRY_AFTER_MS)})))
    RETURNING status, memo, signature, raw_transaction, last_valid_block_height, attempts`;
  return row ?? null;
}

async function markConfirmed(db: Sql, closeAt: number, signature: string, blockTime: number | null, now: number): Promise<void> {
  await db`
    UPDATE weekend_commits
    SET status = 'confirmed', signature = ${signature}, block_time = ${blockTime === null ? null : new Date(blockTime)},
      confirmed_at = COALESCE(confirmed_at, ${new Date(now)}), error = NULL
    WHERE close_at = ${new Date(closeAt)} AND (status <> 'confirmed' OR signature = ${signature})`;
}

function storedTransaction(row: CommitRow): SignedMemo | null {
  if (!row.signature || !row.raw_transaction || row.last_valid_block_height === null) return null;
  return { signature: row.signature, rawTransaction: row.raw_transaction, lastValidBlockHeight: Number(row.last_valid_block_height) };
}

async function reusableTransaction(sender: MemoSender, row: CommitRow): Promise<SignedMemo | "confirmed" | null> {
  const stored = storedTransaction(row);
  if (!stored) return null;
  const previous = await sender.status(stored.signature);
  if (previous.state === "confirmed") return "confirmed";
  if (previous.state === "failed") return null;
  return (await sender.blockHeight()) <= stored.lastValidBlockHeight ? stored : null;
}

function errorMessage(error: unknown): string {
  return (error instanceof Error ? error.message : "unknown error").slice(0, 300);
}

export async function runWeekendCommit(deps: CommitDeps, now: number): Promise<CommitRunResult> {
  const { db, sender, site } = deps;
  const holidays = (await getState<{ holidays: MarketHoliday[] }>(db, "holidays"))?.holidays ?? [];
  const today = nyWallTime(now).date;
  const weekAgo = nyWallTime(now - 7 * 24 * 60 * 60 * 1000).date;
  const closure = activeClosure(weekendClosures(weekAgo, today, holidays), now);
  if (!closure) return { status: "idle" };
  const { closeDate, closeAt } = closure;

  const [existing] = await db<CommitRow[]>`
    SELECT status, memo, signature, raw_transaction, last_valid_block_height, attempts FROM weekend_commits WHERE close_at = ${new Date(closeAt)}`;
  if (existing?.status === "confirmed") return { status: "confirmed", closeDate, signature: existing.signature! };

  let row: CommitRow | null;
  if (!existing) {
    const prepared = prepareCommit(closure, await weekendForecastRows(db, closure, now), site);
    if (prepared.count === 0) return { status: "empty", closeDate };
    const inserted = await db<CommitRow[]>`
      INSERT INTO weekend_commits (close_at, close_date, open_at, lock_at, payload, sha256, memo, status, signer, attempts, last_attempt_at)
      VALUES (${new Date(closeAt)}, ${closeDate}, ${new Date(closure.openAt)}, ${new Date(lockAtFor(closure))},
        ${prepared.payload}, ${prepared.sha256}, ${prepared.memo}, 'sending', ${sender.signer}, 1, ${new Date(now)})
      ON CONFLICT (close_at) DO NOTHING
      RETURNING status, memo, signature, raw_transaction, last_valid_block_height, attempts`;
    row = inserted[0] ?? null;
  } else {
    row = await claim(db, closure, now);
  }
  if (!row) return { status: "busy", closeDate };
  const attempt = row.attempts;

  try {
    const reusable = await reusableTransaction(sender, row);
    if (reusable === "confirmed") {
      const landed = await sender.status(row.signature!);
      await markConfirmed(db, closeAt, row.signature!, landed.blockTime, now);
      return { status: "confirmed", closeDate, signature: row.signature! };
    }
    let transaction = reusable;
    if (!transaction) {
      transaction = await sender.sign(row.memo);
      const stored = await db`
        UPDATE weekend_commits
        SET signature = ${transaction.signature}, raw_transaction = ${transaction.rawTransaction},
          last_valid_block_height = ${transaction.lastValidBlockHeight}
        WHERE close_at = ${new Date(closeAt)} AND status = 'sending' AND attempts = ${attempt}
        RETURNING 1`;
      if (stored.length === 0) return { status: "busy", closeDate };
    }
    await sender.send(transaction);
    const landed = await sender.status(transaction.signature);
    await markConfirmed(db, closeAt, transaction.signature, landed.blockTime, Date.now());
    return { status: "confirmed", closeDate, signature: transaction.signature };
  } catch (error) {
    const message = errorMessage(error);
    await db`
      UPDATE weekend_commits SET status = 'failed', error = ${message}
      WHERE close_at = ${new Date(closeAt)} AND status = 'sending' AND attempts = ${attempt}`;
    return { status: "failed", closeDate, error: message };
  }
}

export async function reconcileCommits(deps: Pick<CommitDeps, "db" | "sender">, now: number): Promise<number> {
  const { db, sender } = deps;
  const rows = await db<{ close_at: Date; signature: string }[]>`
    SELECT close_at, signature FROM weekend_commits
    WHERE signature IS NOT NULL AND (status <> 'confirmed' OR block_time IS NULL) AND close_at > ${new Date(now - RECONCILE_WINDOW_MS)}
    ORDER BY close_at DESC LIMIT 3`;
  let updated = 0;
  for (const row of rows) {
    const landed = await sender.status(row.signature);
    if (landed.state !== "confirmed") continue;
    await markConfirmed(db, row.close_at.getTime(), row.signature, landed.blockTime, now);
    updated++;
  }
  return updated;
}
