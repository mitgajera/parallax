import { impliedOpen, moveDirection, scoreWeekendSignal } from "@/lib/pricing/weekend";

export const WEEKEND_LIQUID_USD = 25_000;
export const MAX_IMPLIED_MOVE_PCT = 25;
export const MAX_CLOSE_MISMATCH_PCT = 1;

export interface WeekendTokenInput {
  mint: string;
  rwaId: string;
  ticker: string;
  assetName: string;
  tokenSymbol: string;
  issuerName: string;
  referenceSymbol: string;
  liquidityUsd: number | null;
  tokenAtClose: number;
  tokenLatest: number;
  tokenLatestAt: number;
}

export interface WeekendReference {
  recordedClose: number | null;
  mondayOpen: number | null;
  mondayPreviousClose: number | null;
}

export type ExcludedReason = "no_close" | "close_mismatch" | "implausible_move" | "no_weekend_trading" | "not_committed";

interface RowBase {
  rwaId: string;
  ticker: string;
  assetName: string;
  tokenSymbol: string;
  issuerName: string;
  mint: string;
  issuerCount: number;
  liquidityUsd: number | null;
  liquid: boolean;
  tokenLatestAt: number;
}

export type WeekendRow =
  | (RowBase & {
      status: "scored";
      fridayClose: number;
      impliedOpen: number;
      impliedMovePct: number;
      actualOpen: number;
      actualMovePct: number;
      errorPct: number;
      directionCorrect: boolean;
    })
  | (RowBase & { status: "pending"; fridayClose: number; impliedOpen: number; impliedMovePct: number })
  | (RowBase & { status: "excluded"; reason: ExcludedReason });

export type ScoredRow = Extract<WeekendRow, { status: "scored" }>;

export interface WeekendSummary {
  scored: number;
  directionHits: number;
  directionHitPct: number | null;
  medianAbsErrorPct: number | null;
  meanAbsErrorPct: number | null;
  baselineMeanAbsErrorPct: number | null;
  errorReductionPct: number | null;
  alwaysUpHits: number;
  alwaysUpHitPct: number | null;
}

function pickMostLiquid(tokens: WeekendTokenInput[]): WeekendTokenInput {
  return tokens.reduce((best, token) => {
    const diff = (token.liquidityUsd ?? 0) - (best.liquidityUsd ?? 0);
    return diff > 0 || (diff === 0 && token.mint < best.mint) ? token : best;
  });
}

function fridayCloseFor(reference: WeekendReference | undefined): number | "close_mismatch" | null {
  if (!reference) return null;
  const { recordedClose, mondayPreviousClose } = reference;
  if (mondayPreviousClose && recordedClose) {
    const mismatchPct = Math.abs(mondayPreviousClose / recordedClose - 1) * 100;
    return mismatchPct > MAX_CLOSE_MISMATCH_PCT ? "close_mismatch" : mondayPreviousClose;
  }
  return mondayPreviousClose ?? recordedClose ?? null;
}

function buildRow(
  token: WeekendTokenInput,
  issuerCount: number,
  reference: WeekendReference | undefined,
  committed: Map<string, number> | null,
): WeekendRow {
  const base: RowBase = {
    rwaId: token.rwaId,
    ticker: token.ticker,
    assetName: token.assetName,
    tokenSymbol: token.tokenSymbol,
    issuerName: token.issuerName,
    mint: token.mint,
    issuerCount,
    liquidityUsd: token.liquidityUsd,
    liquid: (token.liquidityUsd ?? 0) >= WEEKEND_LIQUID_USD,
    tokenLatestAt: token.tokenLatestAt,
  };
  const fridayClose = fridayCloseFor(reference);
  if (fridayClose === null) return { ...base, status: "excluded", reason: "no_close" };
  if (fridayClose === "close_mismatch") return { ...base, status: "excluded", reason: "close_mismatch" };
  if (token.tokenLatest === token.tokenAtClose) return { ...base, status: "excluded", reason: "no_weekend_trading" };

  const implied = impliedOpen({ fridayClose, tokenAtFridayClose: token.tokenAtClose, tokenNow: token.tokenLatest });
  const impliedMovePct = (implied / fridayClose - 1) * 100;
  if (Math.abs(impliedMovePct) > MAX_IMPLIED_MOVE_PCT) return { ...base, status: "excluded", reason: "implausible_move" };

  const actualOpen = reference?.mondayOpen;
  if (!actualOpen) return { ...base, status: "pending", fridayClose, impliedOpen: implied, impliedMovePct };
  if (committed && base.liquid) {
    const committedMove = committed.get(token.mint);
    if (committedMove === undefined) return { ...base, status: "excluded", reason: "not_committed" };
    const committedOpen = fridayClose * (1 + committedMove / 100);
    const score = scoreWeekendSignal({ fridayClose, impliedOpen: committedOpen, actualOpen });
    return { ...base, status: "scored", fridayClose, impliedOpen: committedOpen, actualOpen, ...score };
  }
  const score = scoreWeekendSignal({ fridayClose, impliedOpen: implied, actualOpen });
  return { ...base, status: "scored", fridayClose, impliedOpen: implied, actualOpen, ...score };
}

export function buildWeekendRows(
  tokens: WeekendTokenInput[],
  references: Map<string, WeekendReference>,
  committed: Map<string, number> | null = null,
): WeekendRow[] {
  const byAsset = new Map<string, WeekendTokenInput[]>();
  for (const token of tokens) {
    if (!(token.tokenAtClose > 0) || !(token.tokenLatest > 0)) continue;
    const list = byAsset.get(token.rwaId);
    if (list) list.push(token);
    else byAsset.set(token.rwaId, [token]);
  }
  const rows = [...byAsset.values()].map((list) => {
    const token = pickMostLiquid(list);
    return buildRow(token, list.length, references.get(token.referenceSymbol), committed);
  });
  return rows.sort((a, b) => (b.liquidityUsd ?? 0) - (a.liquidityUsd ?? 0) || a.ticker.localeCompare(b.ticker));
}

function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

function mean(values: number[]): number | null {
  return values.length === 0 ? null : values.reduce((sum, value) => sum + value, 0) / values.length;
}

export function summarizeWeekend(rows: WeekendRow[]): WeekendSummary {
  const scored = rows.filter((row): row is ScoredRow => row.status === "scored" && row.liquid);
  const absErrors = scored.map((row) => Math.abs(row.errorPct));
  const directionHits = scored.filter((row) => row.directionCorrect).length;
  const meanAbsErrorPct = mean(absErrors);
  const baselineMeanAbsErrorPct = mean(scored.map((row) => Math.abs(row.actualMovePct)));
  const alwaysUpHits = scored.filter((row) => moveDirection(row.actualMovePct) === 1).length;
  return {
    scored: scored.length,
    directionHits,
    directionHitPct: scored.length === 0 ? null : (directionHits / scored.length) * 100,
    medianAbsErrorPct: median(absErrors),
    meanAbsErrorPct,
    baselineMeanAbsErrorPct,
    errorReductionPct:
      meanAbsErrorPct === null || !baselineMeanAbsErrorPct ? null : (1 - meanAbsErrorPct / baselineMeanAbsErrorPct) * 100,
    alwaysUpHits,
    alwaysUpHitPct: scored.length === 0 ? null : (alwaysUpHits / scored.length) * 100,
  };
}
