import type { Sql } from "@/lib/db/client";
import { getState } from "@/lib/db/repo";
import type { MarketHoliday } from "@/lib/domain/types";
import { nyWallTime } from "@/lib/session/ny-time";
import { type MarketClosure, weekendClosures } from "@/lib/session/us-equity";
import { committedMoves, lockAtFor } from "@/lib/weekend/commit";
import { buildWeekendRows, summarizeWeekend, type WeekendReference, type WeekendRow, type WeekendSummary, type WeekendTokenInput } from "@/lib/weekend/model";

export const MAX_WEEKENDS = 8;
const CLOSE_WINDOW_MS = 35 * 60 * 1000;
const LATEST_WINDOW_MS = 90 * 60 * 1000;
const OPEN_QUOTE_WINDOW_MS = 7 * 60 * 60 * 1000;
const CLOSE_QUOTE_WINDOW_MS = 3 * 60 * 60 * 1000;
const UNDEFINED_TABLE = "42P01";

export type WeekendPhase = "live" | "awaiting_open" | "scored";

export interface WeekendCommitView {
  status: "sending" | "confirmed" | "failed";
  sha256: string;
  signature: string | null;
  lockAt: number;
  confirmedAt: number | null;
  blockTime: number | null;
  landedBeforeOpen: boolean | null;
  count: number;
}

export interface WeekendResult {
  closure: MarketClosure;
  phase: WeekendPhase;
  rows: WeekendRow[];
  summary: WeekendSummary;
  commit: WeekendCommitView | null;
  closeRecorded: boolean;
}

interface CommitRecord {
  status: WeekendCommitView["status"];
  sha256: string;
  signature: string | null;
  lock_at: Date;
  confirmed_at: Date | null;
  block_time: Date | null;
  payload: string;
}

async function weekendCommit(db: Sql, closure: MarketClosure): Promise<{ view: WeekendCommitView; moves: Map<string, number> } | null> {
  const records = await db<CommitRecord[]>`
    SELECT status, sha256, signature, lock_at, confirmed_at, block_time, payload FROM weekend_commits WHERE close_at = ${new Date(closure.closeAt)}`.catch(
    (error: unknown) => {
      if ((error as { code?: string }).code === UNDEFINED_TABLE) return [] as CommitRecord[];
      throw error;
    },
  );
  const [record] = records;
  if (!record) return null;
  const moves = committedMoves(record.payload);
  const blockTime = record.block_time?.getTime() ?? null;
  return {
    view: {
      status: record.status,
      sha256: record.sha256,
      signature: record.signature,
      lockAt: record.lock_at.getTime(),
      confirmedAt: record.confirmed_at?.getTime() ?? null,
      blockTime,
      landedBeforeOpen: blockTime === null ? null : blockTime < closure.openAt,
      count: moves.size,
    },
    moves,
  };
}

export interface WeekendSignalData {
  weekends: WeekendResult[];
  nextClosure: MarketClosure | null;
  now: number;
}

interface TokenRecord {
  mint: string;
  rwa_id: string;
  ticker: string;
  asset_name: string;
  token_symbol: string;
  issuer_name: string;
  reference_symbol: string;
  liquidity_usd: number | null;
  token_at_close: number;
  token_latest: number;
  latest_at: Date;
}

async function weekendTokens(db: Sql, closure: MarketClosure, cutoff: number): Promise<WeekendTokenInput[]> {
  const close = new Date(closure.closeAt);
  const rows = await db<TokenRecord[]>`
    WITH at_close AS (
      SELECT DISTINCT ON (mint) mint, token_price_usd, liquidity_usd
      FROM snapshots
      WHERE observed_at BETWEEN ${new Date(closure.closeAt - CLOSE_WINDOW_MS)} AND ${new Date(closure.closeAt + CLOSE_WINDOW_MS)}
      ORDER BY mint, abs(extract(epoch FROM observed_at - ${close}::timestamptz))
    ), latest AS (
      SELECT DISTINCT ON (mint) mint, token_price_usd, observed_at
      FROM snapshots
      WHERE observed_at >= ${new Date(cutoff - LATEST_WINDOW_MS)} AND observed_at < ${new Date(cutoff)}
      ORDER BY mint, observed_at DESC
    )
    SELECT c.mint, t.rwa_id, a.ticker, a.name AS asset_name, t.symbol AS token_symbol, t.issuer_name, a.reference_symbol,
      c.liquidity_usd, c.token_price_usd AS token_at_close, l.token_price_usd AS token_latest, l.observed_at AS latest_at
    FROM at_close c
    JOIN latest l ON l.mint = c.mint
    JOIN asset_tokens t ON t.mint = c.mint
    JOIN assets a ON a.rwa_id = t.rwa_id
    WHERE a.asset_class IN ('stock', 'etf') AND a.reference_symbol IS NOT NULL`;
  return rows.map((row) => ({
    mint: row.mint,
    rwaId: row.rwa_id,
    ticker: row.ticker,
    assetName: row.asset_name,
    tokenSymbol: row.token_symbol,
    issuerName: row.issuer_name,
    referenceSymbol: row.reference_symbol,
    liquidityUsd: row.liquidity_usd,
    tokenAtClose: row.token_at_close,
    tokenLatest: row.token_latest,
    tokenLatestAt: row.latest_at.getTime(),
  }));
}

async function weekendReferences(db: Sql, closure: MarketClosure, now: number): Promise<Map<string, WeekendReference>> {
  const closedQuotes = await db<{ reference_symbol: string; reference_price: number }[]>`
    SELECT DISTINCT ON (reference_symbol) reference_symbol, reference_price
    FROM snapshots
    WHERE observed_at >= ${new Date(closure.closeAt)} AND observed_at < ${new Date(Math.min(closure.closeAt + CLOSE_QUOTE_WINDOW_MS, closure.openAt, now))}
      AND reference_symbol IS NOT NULL
      AND reference_observed_at >= ${new Date(closure.closeAt - 60_000)} AND reference_observed_at < ${new Date(closure.openAt)}
    ORDER BY reference_symbol, observed_at`;
  const openQuotes =
    now < closure.openAt
      ? []
      : await db<{ reference_symbol: string; reference_open: number; reference_previous_close: number }[]>`
          SELECT DISTINCT ON (reference_symbol) reference_symbol, reference_open, reference_previous_close
          FROM snapshots
          WHERE observed_at >= ${new Date(closure.openAt)} AND observed_at <= ${new Date(Math.min(closure.openAt + OPEN_QUOTE_WINDOW_MS, now))}
            AND reference_observed_at >= ${new Date(closure.openAt)}
            AND reference_open > 0 AND reference_previous_close > 0
          ORDER BY reference_symbol, observed_at`;

  const references = new Map<string, WeekendReference>();
  for (const quote of closedQuotes) {
    references.set(quote.reference_symbol, { recordedClose: quote.reference_price, mondayOpen: null, mondayPreviousClose: null });
  }
  for (const quote of openQuotes) {
    const recordedClose = references.get(quote.reference_symbol)?.recordedClose ?? null;
    references.set(quote.reference_symbol, {
      recordedClose,
      mondayOpen: quote.reference_open,
      mondayPreviousClose: quote.reference_previous_close,
    });
  }
  return references;
}

export async function weekendForecastRows(db: Sql, closure: MarketClosure, now: number): Promise<WeekendRow[]> {
  const [tokens, references] = await Promise.all([weekendTokens(db, closure, Math.min(now, lockAtFor(closure))), weekendReferences(db, closure, now)]);
  return buildWeekendRows(tokens, references);
}

async function closeRecorded(db: Sql, closure: MarketClosure): Promise<boolean> {
  const [row] = await db<{ recorded: boolean }[]>`
    SELECT EXISTS (
      SELECT 1 FROM snapshots
      WHERE observed_at BETWEEN ${new Date(closure.closeAt - CLOSE_WINDOW_MS)} AND ${new Date(closure.closeAt + CLOSE_WINDOW_MS)}
    ) AS recorded`;
  return Boolean(row?.recorded);
}

async function weekendResult(db: Sql, closure: MarketClosure, now: number): Promise<WeekendResult> {
  const [tokens, references, commit, recorded] = await Promise.all([
    weekendTokens(db, closure, Math.min(now, lockAtFor(closure))),
    weekendReferences(db, closure, now),
    weekendCommit(db, closure),
    closeRecorded(db, closure),
  ]);
  const committed = commit?.view.status === "confirmed" && commit.view.landedBeforeOpen ? commit.moves : null;
  const rows = buildWeekendRows(tokens, references, committed);
  const phase: WeekendPhase = now < closure.openAt ? "live" : rows.some((row) => row.status === "scored") ? "scored" : "awaiting_open";
  return { closure, phase, rows, summary: summarizeWeekend(rows), commit: commit?.view ?? null, closeRecorded: recorded };
}

export async function getWeekendSignal(db: Sql, now: number): Promise<WeekendSignalData> {
  const holidays = (await getState<{ holidays: MarketHoliday[] }>(db, "holidays"))?.holidays ?? [];
  const [first] = await db<{ first: Date | null }[]>`SELECT min(observed_at) AS first FROM snapshots`;
  const today = nyWallTime(now).date;
  const upcoming = weekendClosures(today, nyWallTime(now + 14 * 24 * 60 * 60 * 1000).date, holidays);
  const nextClosure = upcoming.find((closure) => closure.closeAt > now) ?? null;
  if (!first?.first) return { weekends: [], nextClosure, now };

  const firstAt = first.first.getTime();
  const closures = weekendClosures(nyWallTime(firstAt).date, today, holidays)
    .filter((closure) => closure.closeAt - CLOSE_WINDOW_MS >= firstAt && closure.closeAt <= now)
    .slice(-MAX_WEEKENDS)
    .reverse();
  const weekends = await Promise.all(closures.map((closure) => weekendResult(db, closure, now)));
  return { weekends, nextClosure, now };
}
