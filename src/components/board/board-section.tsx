import { connection } from "next/server";
import { getTokenSeries } from "@/lib/queries/token-series";
import type { ReactNode } from "react";
import { IssuerLogo, Logo } from "@/components/app/logo";
import { Roll } from "@/components/app/roll";
import { pct, isUp } from "@/components/app/fmt";
import registry from "@/data/registry.json";
import { sql } from "@/lib/db/client";
import type { SessionState } from "@/lib/domain/types";
import type { BoardRow } from "@/lib/queries/board";
import { loadBoard } from "@/lib/queries/load-board";
import { loadWeekendSignal, type WeekendLoad } from "@/lib/queries/load-weekend";
import { loadMarketSessions } from "@/lib/queries/session";
import { type AssetGroup, groupByAsset, LIQUID_GROUP_USD, paramsFromRecord, parseFilters } from "./board-model";
import { packHourly, type PackedSeries } from "./gap-chart-geometry";
import { type GapSeries, MarketExplorer } from "./market-explorer";
import { type ClassTab, toCompany } from "./markets-model";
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

function Kpi({ label, value, sub, tone, viz }: { label: string; value: string | null; sub: string; tone?: "up" | "down"; viz?: ReactNode }) {
  return (
    <div className={`kpi${tone ? ` ${tone}` : ""}${viz ? " has-viz" : ""}`}>
      <small>{label}</small>
      <b>{value === null ? "–" : <Roll value={value} />}</b>
      <span>{sub}</span>
      {viz && <div className="kviz">{viz}</div>}
    </div>
  );
}

function SplitBar({ up, down, drift }: { up: number; down: number; drift: boolean }) {
  const total = up + down;
  if (total === 0) return null;
  return (
    <div className="ksplit" aria-label={`${up} above real, ${down} below real`}>
      <div className="ksplit-bar">
        <i className="up" style={{ width: `${(up / total) * 100}%` }} />
        <i className="down" style={{ width: `${(down / total) * 100}%` }} />
      </div>
      <div className="ksplit-l mono">
        <span className="up">▲ {up} above</span>
        {drift && <span className="dim">drift</span>}
        <span className="down">{down} below ▼</span>
      </div>
    </div>
  );
}

function VersusBars({ signal, baseline }: { signal: number; baseline: number | null }) {
  return (
    <div className="kvs">
      <div>
        <span>Parallax</span>
        <i style={{ width: `${signal}%` }} className="tok" />
        <b className="mono">{Math.round(signal)}%</b>
      </div>
      {baseline !== null && (
        <div>
          <span>Always up</span>
          <i style={{ width: `${baseline}%` }} />
          <b className="mono">{Math.round(baseline)}%</b>
        </div>
      )}
    </div>
  );
}

function Kpis({ rows, equities, weekend }: { rows: BoardRow[]; equities: SessionState | null; weekend: WeekendLoad }) {
  const companies = groupByAsset(rows).map(toCompany);
  const tradable = companies.filter((company) => company.tradable).length;
  const liquid = companies.filter((company) => company.liquidityUsd >= LIQUID_GROUP_USD && company.gap !== null);
  const widest = [...liquid].sort((a, b) => Math.abs(b.gap ?? 0) - Math.abs(a.gap ?? 0))[0];
  const open = equities?.session === "open";
  const split = open ? companies.filter((company) => company.tradable && company.gap !== null) : liquid;
  const above = split.filter((company) => isUp(company.gap ?? 0)).length;
  const below = split.length - above;
  const issuerNames = [...new Set(rows.map((row) => row.issuerName))];
  const scored = weekend.status === "ok" ? weekend.weekends.find((w) => w.phase === "scored" && w.summary.scored > 0 && w.summary.directionHitPct !== null) : undefined;
  return (
    <section className="kpis" aria-label="Market summary">
      <Kpi
        label="Tradable now"
        value={String(tradable)}
        sub={equities ? equities.session === "open" ? "Market open · liquid tokens vs real" : `${SESSION_COPY[equities.session]} · not tradable` : "Market status unavailable"}
        viz={<SplitBar up={above} down={below} drift={equities?.session !== "open"} />}
      />
      {widest && widest.gap !== null ? (
        <Kpi
          label={`Widest liquid gap · ${widest.ticker}`}
          value={pct(widest.gap)}
          sub={widest.tradable ? "Tradable now" : "Drift, not tradable"}
          tone={isUp(widest.gap) ? "up" : "down"}
          viz={<span className="kco"><Logo ticker={widest.ticker} image={widest.image} size={22} /><span>{widest.name}</span></span>}
        />
      ) : (
        <Kpi label="Widest gap" value={null} sub="No liquid company has a reference price" />
      )}
      <Kpi
        label="Companies tracked"
        value={REGISTRY_COMPANIES.toLocaleString("en-US")}
        sub={`${companies.length.toLocaleString("en-US")} priced now · ${REGISTRY_TOKENS.toLocaleString("en-US")} tokens · ${REGISTRY_ISSUERS} issuers`}
        viz={
          <span className="kstack">
            {issuerNames.slice(0, 5).map((name) => (
              <span key={name} className="kstack-i">
                <IssuerLogo name={name} size={22} />
              </span>
            ))}
            {issuerNames.length > 5 && <span className="kstack-more mono">+{issuerNames.length - 5}</span>}
          </span>
        }
      />
      {scored && scored.summary.directionHitPct !== null && (
        <Kpi
          label="Weekend Signal"
          value={`${Math.round(scored.summary.directionHitPct)}%`}
          sub={scored.summary.alwaysUpHitPct === null ? `${scored.summary.scored} scored` : `vs ${Math.round(scored.summary.alwaysUpHitPct)}% guessing up`}
          viz={<VersusBars signal={scored.summary.directionHitPct} baseline={scored.summary.alwaysUpHitPct} />}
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
  const priced = groups.filter((group) => group.best.gapPct !== null);
  const mints = [...new Set(priced.flatMap((group) => [group.best.mint, group.lead.mint, ...group.tokens.map((token) => token.mint)]))];
  const [loaded, tokenSeries] = await Promise.all([loadGapSeries(mints, board.now), getTokenSeries(sql(), mints, board.now).catch(() => null)]);
  const series: GapSeries | null = loaded && {};
  if (loaded && series) {
    for (const group of groups) {
      const pick = historyFor(group, loaded);
      if (pick) series[group.best.mint] = pick;
    }
  }
  const issuers = [...new Set(board.rows.map((row) => row.issuerName))];
  const start = initialTab(params, issuers);

  return (
    <>
      <Kpis rows={board.rows} equities={sessions?.equities ?? null} weekend={weekend} />
      <MarketExplorer rows={board.rows} series={series} tokenSeries={tokenSeries} now={board.now} initialTab={start.tab} initialQuery={start.query} initialIssuer={start.issuer} />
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

const MIN_HISTORY_POINTS = 36;

function filled(packed: PackedSeries | undefined): number {
  return packed ? packed.g.filter((gap) => gap !== null).length : 0;
}

function historyFor(group: AssetGroup, loaded: Record<string, PackedSeries>): PackedSeries | null {
  for (const mint of [group.best.mint, group.lead.mint]) if (filled(loaded[mint]) >= MIN_HISTORY_POINTS) return loaded[mint];
  const longest = group.tokens.map((token) => loaded[token.mint]).sort((x, y) => filled(y) - filled(x))[0];
  return filled(longest) >= 3 ? longest : null;
}

const REGISTRY_COMPANIES = registry.length;
const REGISTRY_TOKENS = registry.reduce((sum, asset) => sum + asset.tokens.length, 0);
const REGISTRY_ISSUERS = new Set(registry.flatMap((asset) => asset.tokens.map((token) => token.issuerName))).size;
