import { connection } from "next/server";
import { Roll } from "@/components/app/roll";
import { pct, isUp } from "@/components/app/fmt";
import { sql } from "@/lib/db/client";
import type { SessionState } from "@/lib/domain/types";
import type { BoardRow } from "@/lib/queries/board";
import { loadBoard } from "@/lib/queries/load-board";
import { loadWeekendSignal, type WeekendLoad } from "@/lib/queries/load-weekend";
import { loadMarketSessions } from "@/lib/queries/session";
import { groupByAsset, LIQUID_GROUP_USD, paramsFromRecord, parseFilters } from "./board-model";
import { packHourly } from "./gap-chart-geometry";
import { type GapSeries, MarketExplorer } from "./market-explorer";
import { type ClassTab, toCompany } from "./markets-model";
import { LiveRefresh } from "./live-refresh";
import { MarketsRetry } from "./markets-retry";

type SearchParamsRecord = Record<string, string | string[] | undefined>;

const SERIES_HOURS = 72;

async function loadGapSeries(mints: string[], now: number): Promise<GapSeries | null> {
  if (mints.length === 0) return {};
  try {
    const rows = await sql()<{ mint: string; hour: number; gap: number; open: boolean }[]>`
      SELECT mint, floor(extract(epoch FROM observed_at) / 3600)::int AS hour, avg(gap_pct)::float8 AS gap, avg(CASE WHEN session = 'open' THEN 1 ELSE 0 END) > 0.5 AS open
      FROM snapshots
      WHERE mint = ANY(${mints}) AND observed_at >= ${new Date(now - SERIES_HOURS * 3_600_000)} AND gap_pct IS NOT NULL AND drift_reason IS DISTINCT FROM 'implausible_gap'
      GROUP BY 1, 2 ORDER BY 1, 2`;
    const byMint = new Map<string, { hour: number; gap: number; open: boolean }[]>();
    for (const row of rows) {
      const list = byMint.get(row.mint) ?? [];
      list.push({ hour: row.hour, gap: row.gap, open: row.open });
      byMint.set(row.mint, list);
    }
    const out: GapSeries = {};
    for (const [mint, hours] of byMint) {
      const packed = packHourly(hours);
      if (packed) out[mint] = packed;
    }
    return out;
  } catch {
    return null;
  }
}

const SESSION_COPY: Record<SessionState["session"], string> = { open: "Market open", pre: "Pre-market", post: "After hours", closed: "Market closed" };

function Kpi({ label, value, sub, tone }: { label: string; value: string | null; sub: string; tone?: "up" | "down" }) {
  return (
    <div className={`kpi${tone ? ` ${tone}` : ""}`}>
      <small>{label}</small>
      <b>{value === null ? "–" : <Roll value={value} />}</b>
      <span>{sub}</span>
    </div>
  );
}

function Kpis({ rows, equities, weekend }: { rows: BoardRow[]; equities: SessionState | null; weekend: WeekendLoad }) {
  const companies = groupByAsset(rows).map(toCompany);
  const tradable = companies.filter((company) => company.tradable).length;
  const widest = companies
    .filter((company) => company.liquidityUsd >= LIQUID_GROUP_USD && company.gap !== null)
    .sort((a, b) => Math.abs(b.gap ?? 0) - Math.abs(a.gap ?? 0))[0];
  const issuers = new Set(rows.map((row) => row.issuerName)).size;
  const scored = weekend.status === "ok" ? weekend.weekends.find((w) => w.phase === "scored" && w.summary.scored > 0 && w.summary.directionHitPct !== null) : undefined;
  return (
    <section className="kpis" aria-label="Market summary">
      <Kpi label="Tradable now" value={String(tradable)} sub={equities ? SESSION_COPY[equities.session] : "Market status unavailable"} />
      {widest && widest.gap !== null ? (
        <Kpi label={`Widest gap · ${widest.ticker}`} value={pct(widest.gap)} sub={widest.tradable ? widest.name : `${widest.name} · drift, not tradable`} tone={isUp(widest.gap) ? "up" : "down"} />
      ) : (
        <Kpi label="Widest gap" value={null} sub="No liquid company has a reference price" />
      )}
      <Kpi label="Companies" value={String(companies.length)} sub={`${rows.length} tokens · ${issuers} issuers`} />
      {scored && scored.summary.directionHitPct !== null && (
        <Kpi
          label="Weekend Signal"
          value={`${Math.round(scored.summary.directionHitPct)}%`}
          sub={scored.summary.alwaysUpHitPct === null ? `${scored.summary.scored} scored` : `vs ${Math.round(scored.summary.alwaysUpHitPct)}% guessing up`}
        />
      )}
    </section>
  );
}

function initialTab(params: SearchParamsRecord, issuers: string[]): { tab: ClassTab; query: string; issuer: string | null } {
  const filters = parseFilters(paramsFromRecord(params), issuers);
  const tab = params.view === "watchlist" ? "watchlist" : filters.assetClass;
  return { tab, query: filters.query, issuer: filters.issuer };
}

export async function MarketsBody({ searchParams }: { searchParams: Promise<SearchParamsRecord> }) {
  await connection();
  const [board, sessions, weekend, params] = await Promise.all([loadBoard(), loadMarketSessions(), loadWeekendSignal(), searchParams]);

  if (board.status === "error") return <MarketsError />;
  if (board.rows.length === 0) {
    return (
      <div className="table mk-state">
        <div className="empty">
          <b>No snapshots yet.</b>
          <span>The recorder runs every minute. Check back shortly.</span>
        </div>
      </div>
    );
  }

  const groups = groupByAsset(board.rows);
  const mints = [...new Set(groups.filter((group) => group.best.gapPct !== null).flatMap((group) => [group.best.mint, group.lead.mint]))];
  const loaded = await loadGapSeries(mints, board.now);
  const series: GapSeries | null = loaded && {};
  if (loaded && series) {
    for (const group of groups) {
      const mint = loaded[group.best.mint] ? group.best.mint : group.lead.mint;
      if (loaded[mint]) series[mint] = loaded[mint];
    }
  }
  const issuers = [...new Set(board.rows.map((row) => row.issuerName))];
  const start = initialTab(params, issuers);

  return (
    <>
      <Kpis rows={board.rows} equities={sessions?.equities ?? null} weekend={weekend} />
      <MarketExplorer rows={board.rows} series={series} now={board.now} initialTab={start.tab} initialQuery={start.query} initialIssuer={start.issuer} />
      <LiveRefresh />
    </>
  );
}

export function MarketsError() {
  return (
    <div className="table mk-state" role="alert">
      <div className="empty">
        <b>Couldn&apos;t load markets.</b>
        <span>The price database did not respond. This is usually brief.</span>
        <MarketsRetry />
      </div>
    </div>
  );
}

export function MarketsSkeleton() {
  return (
    <div aria-busy="true">
      <p className="sr" role="status">
        Loading markets
      </p>
      <section className="kpis" aria-hidden>
        {[0, 1, 2, 3].map((index) => (
          <div key={index} className="kpi">
            <span className="mk-sk" style={{ width: 90, height: 12 }} />
            <span className="mk-sk" style={{ width: 70, height: 24, marginTop: 4 }} />
            <span className="mk-sk" style={{ width: 120, height: 12, marginTop: 4 }} />
          </div>
        ))}
      </section>
      <div className="bar" aria-hidden>
        <span className="mk-sk" style={{ width: 380, maxWidth: "100%", height: 36, borderRadius: 10 }} />
        <span className="mk-sk" style={{ width: 300, maxWidth: "100%", height: 36, borderRadius: 10 }} />
      </div>
      <div className="table" aria-hidden>
        <div className="th" />
        {Array.from({ length: 10 }, (_, index) => (
          <div key={index} className="mk-sk-row">
            <span className="mk-sk" style={{ width: 30, height: 30, borderRadius: "50%" }} />
            <span className="mk-sk" style={{ width: 160, height: 14 }} />
            <span className="mk-sk mk-sk-r" style={{ width: 92, height: 26, borderRadius: 8 }} />
          </div>
        ))}
      </div>
    </div>
  );
}
