import { sql, type Sql } from "@/lib/db/client";
import type { SessionState } from "@/lib/domain/types";
import { solanaRpcUrl } from "@/lib/env";
import { getMarketSessions } from "@/lib/queries/session";
import { sharedStockRegistry } from "@/lib/queries/shared-reads";
import { getStockRegistryRows, type StockRegistryRow } from "@/lib/queries/stock-registry";
import {
  buildLoans,
  type CollateralExposure,
  collateralExposure,
  type CurvePoint,
  liquidationCurve,
  type NearestLoan,
  nearestLoans,
  type RadarLoan,
  type ScenarioResult,
  scenarioImpact,
  type StockCollateralInfo,
  stockCollateralUsd,
} from "@/lib/radar/model";
import { createKaminoReader, type KaminoMarketData, TOKENIZED_STOCK_MARKETS } from "@/lib/sources/kamino/client";

export const RADAR_CACHE_MS = 5 * 60 * 1000;
export const SCENARIO_MAX_AGE_MS = 30 * 60 * 1000;
export const SCENARIO_MAX_GAP_PCT = 25;
const SCENARIO_DRIFT_REASONS = ["market_closed", "pre_market", "post_market"];
export const NEAREST_LIMIT = 8;
export const NEAREST_MIN_DEBT_USD = 100;

export interface ExposureRow extends CollateralExposure {
  oraclePriceUsd: number | null;
  impliedMovePct: number | null;
}

export interface MarketTotals {
  name: string;
  loans: number;
  debtUsd: number;
  stockCollateralUsd: number;
}

export interface RadarData {
  now: number;
  fetchedAt: number;
  equities: SessionState;
  markets: MarketTotals[];
  failedMarkets: string[];
  loans: number;
  debtUsd: number;
  stockCollateralUsd: number;
  curve: CurvePoint[];
  scenario: (ScenarioResult & { assetsWithMove: number }) | null;
  exposure: ExposureRow[];
  nearest: NearestLoan[];
}

export type RadarLoad = ({ status: "ok" } & RadarData) | { status: "error"; now: number };

interface MarketsSnapshot {
  fetchedAt: number;
  results: { name: string; data: KaminoMarketData | null }[];
}

let cached: MarketsSnapshot | null = null;
let inflight: Promise<MarketsSnapshot> | null = null;

async function readMarkets(now: number): Promise<MarketsSnapshot> {
  if (cached && now - cached.fetchedAt < RADAR_CACHE_MS) return cached;
  if (inflight) return inflight;
  const readMarket = createKaminoReader({ rpcUrl: solanaRpcUrl() });
  inflight = Promise.all(
    TOKENIZED_STOCK_MARKETS.map(async (market) => ({
      name: market.name,
      data: await readMarket(market).catch((error: unknown) => {
        console.error(`radar: reading ${market.name} failed:`, { name: error instanceof Error ? error.name : "unknown" });
        return null;
      }),
    })),
  )
    .then((results) => {
      if (!results.some((result) => result.data)) return cached ?? { fetchedAt: Date.now(), results };
      cached = { fetchedAt: Date.now(), results };
      return cached;
    })
    .finally(() => {
      inflight = null;
    });
  return inflight;
}

function stockRegistry(rows: readonly StockRegistryRow[]): Map<string, StockCollateralInfo> {
  return new Map(rows.map((row) => [row.mint, { rwaId: row.rwa_id, ticker: row.ticker, symbol: row.symbol, issuerName: row.issuer_name }]));
}

interface ScenarioRecord {
  mint: string;
  reference_price: number | null;
  gap_pct: number | null;
  multiplier: number | null;
  drift_reason: string | null;
}

async function getOpenMoves(db: Sql, now: number, oracleByMint: Map<string, number>): Promise<Map<string, number>> {
  const mints = [...oracleByMint.keys()];
  const moves = new Map<string, number>();
  if (mints.length === 0) return moves;
  const records = await db<ScenarioRecord[]>`
    SELECT DISTINCT ON (mint) mint, reference_price, gap_pct, multiplier, drift_reason
    FROM snapshots
    WHERE mint = ANY(${mints}) AND observed_at >= ${new Date(now - SCENARIO_MAX_AGE_MS)}
    ORDER BY mint, observed_at DESC`;
  for (const record of records) {
    const oracle = oracleByMint.get(record.mint);
    if (!oracle || record.reference_price === null || record.reference_price <= 0 || record.gap_pct === null) continue;
    if (!record.drift_reason || !SCENARIO_DRIFT_REASONS.includes(record.drift_reason) || Math.abs(record.gap_pct) > SCENARIO_MAX_GAP_PCT) continue;
    const impliedOracle = record.reference_price * (1 + record.gap_pct / 100) * (record.multiplier ?? 1);
    moves.set(record.mint, impliedOracle / oracle - 1);
  }
  return moves;
}

export async function getRadar(db: Sql, now: number, registry?: () => Promise<StockRegistryRow[]>): Promise<RadarData | null> {
  const [rows, sessions, markets] = await Promise.all([(registry ?? (() => getStockRegistryRows(db)))(), getMarketSessions(db, now), readMarkets(now)]);
  const stocks = stockRegistry(rows);
  const loaded = markets.results.filter((result): result is { name: string; data: KaminoMarketData } => result.data !== null);
  if (loaded.length === 0) return null;

  const loansByMarket = loaded.map((result) => ({ name: result.name, loans: buildLoans(result.data, stocks) }));
  const loans: RadarLoan[] = loansByMarket.flatMap((entry) => entry.loans);

  const oracleByMint = new Map<string, number>();
  for (const result of loaded) for (const reserve of result.data.reserves) if (stocks.has(reserve.mint)) oracleByMint.set(reserve.mint, reserve.priceUsd);

  const marketClosed = sessions.equities.session !== "open";
  const moveByMint = marketClosed ? await getOpenMoves(db, now, oracleByMint) : new Map<string, number>();

  const sum = (list: RadarLoan[], pick: (loan: RadarLoan) => number) => list.reduce((total, loan) => total + pick(loan), 0);

  return {
    now,
    fetchedAt: markets.fetchedAt,
    equities: sessions.equities,
    markets: loansByMarket.map((entry) => ({
      name: entry.name,
      loans: entry.loans.length,
      debtUsd: sum(entry.loans, (loan) => loan.debtUsd),
      stockCollateralUsd: sum(entry.loans, stockCollateralUsd),
    })),
    failedMarkets: markets.results.filter((result) => !result.data).map((result) => result.name),
    loans: loans.length,
    debtUsd: sum(loans, (loan) => loan.debtUsd),
    stockCollateralUsd: sum(loans, stockCollateralUsd),
    curve: liquidationCurve(loans),
    scenario: marketClosed && moveByMint.size > 0 ? { ...scenarioImpact(loans, moveByMint), assetsWithMove: moveByMint.size } : null,
    exposure: collateralExposure(loans).map((entry) => ({
      ...entry,
      oraclePriceUsd: oracleByMint.get(entry.mint) ?? null,
      impliedMovePct: moveByMint.has(entry.mint) ? moveByMint.get(entry.mint)! * 100 : null,
    })),
    nearest: nearestLoans(loans, NEAREST_LIMIT, NEAREST_MIN_DEBT_USD),
  };
}

export async function loadRadar(): Promise<RadarLoad> {
  const now = Date.now();
  try {
    const data = await getRadar(sql(), now, sharedStockRegistry);
    return data ? { status: "ok", ...data } : { status: "error", now };
  } catch {
    return { status: "error", now };
  }
}
