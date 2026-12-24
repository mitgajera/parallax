import { sql, type Sql } from "@/lib/db/client";
import { REGISTRY_COMPANIES, REGISTRY_ISSUER_NAMES, REGISTRY_TOKENS } from "@/lib/registry/stats";
import { HERO_PICKS, type LandingRow, liquidRows, type SparkPoint, WINDOW_ROWS, widestGaps } from "@/lib/landing/model";
import { getBoardSnapshot, newestObservedAt } from "@/lib/queries/board-snapshot";
import { loadRadar } from "@/lib/queries/load-radar";
import { loadWeekendSignal } from "@/lib/queries/load-weekend";
import { sessionsAt } from "@/lib/queries/session";
import { getCoinGeckoSpark } from "@/lib/queries/token-spark";
import { sharedTokenTrace } from "@/lib/queries/shared-reads";
import type { TracePoint } from "@/lib/queries/trace";
import { lockAtFor } from "@/lib/weekend/commit";
import { liveVerdict } from "@/lib/live-verdict";

export const HERO_TRACE_HOURS = 48;
const SPARK_HOURS = 24;
const STRESS_DROP_PCT = 10;

export interface HeroPick extends LandingRow {
  trace: TracePoint[];
}

export interface WindowRow extends LandingRow {
  spark: SparkPoint[];
}

export interface LandingWeekend {
  directionHitPct: number | null;
  alwaysUpHitPct: number | null;
  scored: number;
  nextLockAt: number | null;
  receipt: { sha256: string; signature: string | null; closeDate: string; landedBeforeOpen: boolean | null } | null;
}

export interface LandingRadar {
  loans: number;
  debtUsd: number;
  collateralUsd: number;
  stressDropPct: number;
  stress: { loans: number; debtUsd: number } | null;
  fetchedAt: number;
}

export interface LandingData {
  now: number;
  recordedAt: number | null;
  market: { open: boolean; nextOpenAt: number; nextCloseAt: number | null };
  companies: number;
  priced: number;
  tokens: number;
  issuers: string[];
  rows: WindowRow[];
  heroes: HeroPick[];
  widest: LandingRow[];
  weekend: LandingWeekend | null;
  radar: LandingRadar | null;
}

async function getSparks(db: Sql, mints: string[], now: number): Promise<Map<string, SparkPoint[]>> {
  const rows = await db<{ mint: string; hour: Date; price: number }[]>`
    SELECT mint, date_trunc('hour', observed_at) AS hour, avg(token_price_usd)::float8 AS price
    FROM snapshots
    WHERE mint = ANY(${mints}) AND observed_at >= ${new Date(now - SPARK_HOURS * 60 * 60 * 1000)}
    GROUP BY 1, 2
    ORDER BY 1, 2`;
  const byMint = new Map<string, SparkPoint[]>();
  for (const row of rows) {
    const list = byMint.get(row.mint) ?? [];
    list.push({ t: row.hour.getTime(), price: row.price });
    byMint.set(row.mint, list);
  }
  return byMint;
}

async function weekendPart(): Promise<LandingWeekend | null> {
  const load = await loadWeekendSignal();
  if (load.status !== "ok") return null;
  const scored = load.weekends.find((weekend) => weekend.phase === "scored" && weekend.summary.scored > 0);
  const committed = load.weekends.find((weekend) => weekend.commit?.status === "confirmed" && weekend.commit.signature);
  if (!scored && !committed) return null;
  return {
    directionHitPct: scored?.summary.directionHitPct ?? null,
    alwaysUpHitPct: scored?.summary.alwaysUpHitPct ?? null,
    scored: scored?.summary.scored ?? 0,
    nextLockAt: load.nextClosure ? lockAtFor(load.nextClosure) : null,
    receipt:
      committed?.commit
        ? {
            sha256: committed.commit.sha256,
            signature: committed.commit.signature,
            closeDate: committed.closure.closeDate,
            landedBeforeOpen: committed.commit.landedBeforeOpen,
          }
        : null,
  };
}

async function radarPart(): Promise<LandingRadar | null> {
  const radar = await loadRadar();
  if (radar.status !== "ok" || radar.loans === 0) return null;
  const point = radar.curve.find((entry) => entry.dropPct === STRESS_DROP_PCT);
  return {
    loans: radar.loans,
    debtUsd: radar.debtUsd,
    collateralUsd: radar.stockCollateralUsd,
    stressDropPct: STRESS_DROP_PCT,
    stress: point ? { loans: point.loans, debtUsd: point.debtUsd } : null,
    fetchedAt: radar.fetchedAt,
  };
}

async function settle<T>(promise: Promise<T>): Promise<T | null> {
  try {
    return await promise;
  } catch {
    return null;
  }
}

export async function loadLanding(): Promise<LandingData | null> {
  const now = Date.now();
  const db = sql();
  try {
    const snapshot = await getBoardSnapshot();
    const board = snapshot.rows;
    const sessions = sessionsAt(snapshot.holidays, now);
    const recordedAt = newestObservedAt(board);
    const liquid = liquidRows(board.map((row) => liveVerdict(row, row.assetClass, sessions, now)));
    const windowRows = liquid.slice(0, WINDOW_ROWS);
    const widest = widestGaps(liquid, HERO_PICKS);

    const [sparks, cgSparks, traces, weekend, radar] = await Promise.all([
      settle(getSparks(db, windowRows.map((row) => row.mint), now)),
      Promise.all(windowRows.map((row) => settle(getCoinGeckoSpark(row.rwaId)))),
      Promise.all(
        widest.map((row) =>
          settle(sharedTokenTrace({ mint: row.mint, rwaId: row.rwaId, ticker: row.ticker, symbol: row.ticker, issuerName: "" }, HERO_TRACE_HOURS)),
        ),
      ),
      settle(weekendPart()),
      settle(radarPart()),
    ]);

    const equities = sessions.equities;
    return {
      now,
      recordedAt,
      market: { open: equities.session === "open", nextOpenAt: equities.nextOpenAt, nextCloseAt: equities.nextCloseAt },
      companies: REGISTRY_COMPANIES,
      priced: new Set(board.map((row) => row.rwaId)).size,
      tokens: REGISTRY_TOKENS,
      issuers: REGISTRY_ISSUER_NAMES,
      rows: windowRows.map((row, index) => {
        const fromCoinGecko = cgSparks[index];
        return { ...row, spark: fromCoinGecko && fromCoinGecko.length >= 6 ? fromCoinGecko : (sparks?.get(row.mint) ?? []) };
      }),
      heroes: widest.flatMap((row, index) => {
        const trace = traces[index]?.points;
        return trace && trace.length > 1 ? [{ ...row, trace }] : [];
      }),
      widest,
      weekend,
      radar,
    };
  } catch (error) {
    console.error("landing load failed", error instanceof Error ? error.message : error);
    return null;
  }
}
