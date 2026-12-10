import { createHash } from "node:crypto";
import type { MarketClosure } from "@/lib/session/us-equity";
import type { WeekendRow } from "./model";

export const LOCK_BEFORE_OPEN_MS = 15 * 60 * 1000;
export const SEND_CUTOFF_MS = 2 * 60 * 1000;
export const COMMIT_KIND = "parallax.weekend-forecast";
export const COMMIT_VERSION = 1;

export function lockAtFor(closure: MarketClosure): number {
  return closure.openAt - LOCK_BEFORE_OPEN_MS;
}

export function inCommitWindow(closure: MarketClosure, now: number): boolean {
  return now >= lockAtFor(closure) && now < closure.openAt - SEND_CUTOFF_MS;
}

export interface CommittedForecast {
  ticker: string;
  symbol: string;
  mint: string;
  fridayClose: number;
  impliedOpen: number;
  impliedMovePct: number;
}

export interface CommitPayload {
  kind: typeof COMMIT_KIND;
  v: typeof COMMIT_VERSION;
  closeAt: string;
  openAt: string;
  lockAt: string;
  formula: string;
  forecasts: CommittedForecast[];
}

const round = (value: number, digits: number) => Number(value.toFixed(digits));

export function buildCommitPayload(closure: MarketClosure, rows: WeekendRow[]): CommitPayload {
  const forecasts = rows
    .filter((row): row is Extract<WeekendRow, { status: "pending" }> => row.status === "pending" && row.liquid)
    .map((row) => ({
      ticker: row.ticker,
      symbol: row.tokenSymbol,
      mint: row.mint,
      fridayClose: round(row.fridayClose, 4),
      impliedOpen: round(row.impliedOpen, 4),
      impliedMovePct: round(row.impliedMovePct, 4),
    }))
    .sort((a, b) => a.ticker.localeCompare(b.ticker) || a.mint.localeCompare(b.mint));
  return {
    kind: COMMIT_KIND,
    v: COMMIT_VERSION,
    closeAt: new Date(closure.closeAt).toISOString(),
    openAt: new Date(closure.openAt).toISOString(),
    lockAt: new Date(lockAtFor(closure)).toISOString(),
    formula: "impliedOpen = fridayClose * tokenNow / tokenAtFridayClose",
    forecasts,
  };
}

export function sha256Hex(text: string): string {
  return createHash("sha256").update(text, "utf8").digest("hex");
}

export function commitPath(closeDate: string): string {
  return `/api/weekend/commits/${closeDate}`;
}

export function commitMemo(closeDate: string, sha256: string, site: string): string {
  return `parallax weekend-forecast v${COMMIT_VERSION} ${closeDate} sha256:${sha256} ${site}${commitPath(closeDate)}`;
}

export interface PreparedCommit {
  payload: string;
  sha256: string;
  memo: string;
  count: number;
}

export function prepareCommit(closure: MarketClosure, rows: WeekendRow[], site: string): PreparedCommit {
  const body = buildCommitPayload(closure, rows);
  const payload = JSON.stringify(body);
  const sha256 = sha256Hex(payload);
  return { payload, sha256, memo: commitMemo(closure.closeDate, sha256, site), count: body.forecasts.length };
}

export function committedMoves(payload: string): Map<string, number> {
  const parsed = JSON.parse(payload) as Partial<CommitPayload>;
  const moves = new Map<string, number>();
  if (parsed.kind !== COMMIT_KIND || !Array.isArray(parsed.forecasts)) return moves;
  for (const forecast of parsed.forecasts) {
    if (typeof forecast.mint === "string" && Number.isFinite(forecast.impliedMovePct)) moves.set(forecast.mint, forecast.impliedMovePct);
  }
  return moves;
}
