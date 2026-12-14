"use client";

import { type CSSProperties, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent, type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import { compactUsd, dur, etTime, pct, usd } from "@/components/app/fmt";
import { IssuerLogo, Logo } from "@/components/app/logo";
import { usePageShortcuts } from "@/components/app/page-keys";
import { Roll } from "@/components/app/roll";
import { useNow } from "@/components/app/stores";
import { DataTip, Dropdown, nb, Seg } from "@/components/opportunities/controls";
import type { WeekendResult } from "@/lib/queries/weekend";
import type { MarketClosure } from "@/lib/session/us-equity";
import { type ScoredRow, WEEKEND_LIQUID_USD, type WeekendRow } from "@/lib/weekend/model";
import { excludedSummary, formatClosureRange, formatClosureWindow, formatNyDay, scatterAxis } from "./weekend-format";

type PendingRow = Extract<WeekendRow, { status: "pending" }>;

export interface WeekendViewProps {
  weekends: WeekendResult[];
  nextClosure: MarketClosure | null;
  serverNow: number;
  signing: boolean;
  images: Record<string, string>;
  lockMs: number;
  commitBase: string;
  commitVersion: number;
}

const weekday = (t: number) => formatNyDay(t).split(",")[0];
const pts = (v: number | null) => (v === null || !Number.isFinite(v) ? "–" : `${v.toFixed(2)} pts`);
const pc = (v: number | null) => (v === null ? "–" : `${Math.round(v)}%`);
const sPts = (v: number) => `${v > 0 ? "+" : v < 0 ? "−" : ""}${Math.abs(v).toFixed(2)} pts`;
const shortHash = (v: string) => `${v.slice(0, 8)}…${v.slice(-6)}`;
const LIQUID_LABEL = `$${WEEKEND_LIQUID_USD / 1000}K`;

function Val({ value }: { value: string }) {
  return value === "–" ? <span className="na">–</span> : <Roll value={nb(value)} />;
}

function Move({ value, outline }: { value: number; outline?: boolean }) {
  const tone = value > 0 ? "up" : value < 0 ? "down" : "flat";
  return (
    <span className={`mv ${tone}${outline ? " o" : ""}`}>
      {value > 0 ? "▲" : value < 0 ? "▼" : ""} {pct(value)}
    </span>
  );
}

function Direction({ hit }: { hit: boolean }) {
  return hit ? (
    <span className="dir ok" aria-label="Direction right">
      ✓<span className="t"> Right</span>
    </span>
  ) : (
    <span className="dir no" aria-label="Direction wrong">
      ✗<span className="t"> Wrong</span>
    </span>
  );
}

const ICON: Record<"lock" | "warn" | "ok" | "info" | "ext" | "file", ReactNode> = {
  lock: (
    <svg viewBox="0 0 16 16" aria-hidden>
      <rect x="3" y="7" width="10" height="7" rx="2" />
      <path d="M5.5 7V5a2.5 2.5 0 0 1 5 0v2" />
    </svg>
  ),
  warn: (
    <svg viewBox="0 0 16 16" aria-hidden>
      <path d="M8 2.5 14 13H2z" />
      <path d="M8 6.5v3M8 11.3v.2" />
    </svg>
  ),
  ok: (
    <svg viewBox="0 0 16 16" aria-hidden>
      <path d="M8 1.8 13 4v4c0 3-2.2 5.2-5 6.2C5.2 13.2 3 11 3 8V4z" />
      <path d="m5.8 8 1.6 1.6 3-3.2" />
    </svg>
  ),
  info: (
    <svg viewBox="0 0 16 16" aria-hidden>
      <circle cx="8" cy="8" r="6" />
      <path d="M8 7.2v4M8 5v.2" />
    </svg>
  ),
  ext: (
    <svg viewBox="0 0 16 16" aria-hidden>
      <path d="M5 11 11 5M6 5h5v5" />
    </svg>
  ),
  file: (
    <svg viewBox="0 0 16 16" aria-hidden>
      <path d="M4 2h5l3 3v9H4z" />
      <path d="M9 2v3h3" />
    </svg>
  ),
};

function useArmed(delay = 60) {
  const [armed, setArmed] = useState(false);
  useEffect(() => {
    const timer = window.setTimeout(() => setArmed(true), delay);
    return () => window.clearTimeout(timer);
  }, [delay]);
  return armed;
}

function Bar({ label, value, fill, tip, me }: { label: string; value: string; fill: number; tip: string; me?: boolean }) {
  const armed = useArmed();
  return (
    <div className={`br${me ? " me" : ""}`}>
      <small>{label}</small>
      <div className="trk" data-tip={tip}>
        <i className="fill" style={{ width: armed ? `${Math.max(0, Math.min(100, fill))}%` : 0 }} />
        {tip.includes("coin flip") && <i className="mk" style={{ left: "50%" }} />}
      </div>
      <b>
        <Val value={value} />
      </b>
    </div>
  );
}

function Hero({ weekend }: { weekend: WeekendResult | undefined }) {
  if (!weekend) {
    return (
      <section className="card hero" aria-labelledby="heroH">
        <div className="card-h">
          <h2 id="heroH">Scorecard</h2>
        </div>
        <p className="dim">Nothing scored yet. First score after the next Monday open.</p>
      </section>
    );
  }
  const s = weekend.summary;
  const all = weekend.rows.filter((row) => row.status === "scored");
  const maxErr = Math.max(s.meanAbsErrorPct ?? 0, s.baselineMeanAbsErrorPct ?? 0) || 1;
  const red = s.errorReductionPct;
  return (
    <section className="card hero" aria-labelledby="heroH">
      <div className="card-h">
        <span className="ch">Scorecard</span>
        <span data-tip={`Companies with at least ${LIQUID_LABEL} of token liquidity`}>≥ {LIQUID_LABEL} liquidity</span>
      </div>
      <h2 className="big" id="heroH">
        Right on direction for{" "}
        <span className="tokc">
          <Roll value={nb(`${s.directionHits} of ${s.scored}`)} />
        </span>{" "}
        companies.
      </h2>
      <div className="cmp">
        <div>
          <h3>
            Direction right <em>higher is better</em>
          </h3>
          <Bar me label="Weekend Signal" value={pc(s.directionHitPct)} fill={s.directionHitPct ?? 0} tip="Tick marks a 50% coin flip" />
          <Bar
            label="Always guess up"
            value={pc(s.alwaysUpHitPct)}
            fill={s.alwaysUpHitPct ?? 0}
            tip={`Guessing up was right for ${s.alwaysUpHits} of ${s.scored}. Tick marks a 50% coin flip`}
          />
        </div>
        <div>
          <h3>
            Mean error <em>lower is better</em>
          </h3>
          <Bar
            me
            label="Weekend Signal"
            value={pts(s.meanAbsErrorPct)}
            fill={((s.meanAbsErrorPct ?? 0) / maxErr) * 100}
            tip="Average absolute gap between implied and actual move"
          />
          <Bar
            label="Assume no move"
            value={pts(s.baselineMeanAbsErrorPct)}
            fill={((s.baselineMeanAbsErrorPct ?? 0) / maxErr) * 100}
            tip="Forecast Monday's open as Friday's close"
          />
        </div>
      </div>
      <div className="minis">
        <div>
          <small>Median error</small>
          <b>
            <Val value={pts(s.medianAbsErrorPct)} />
          </b>
        </div>
        <div>
          <small>Less error than no move</small>
          <b>
            <Val value={red === null ? "–" : `${red < 0 ? "−" : ""}${Math.abs(Math.round(red))}%`} />
          </b>
        </div>
        <div>
          <small>Scored</small>
          <b data-tip={`${all.length - s.scored} more with thin liquidity are shown but not counted`} tabIndex={0}>
            <Roll value={String(s.scored)} />
            <span className="u">of {all.length}</span>
          </b>
        </div>
      </div>
    </section>
  );
}

function lockState(closure: MarketClosure, now: number, lockMs: number) {
  const lock = closure.openAt - lockMs;
  const lockAt = `${weekday(lock)} ${etTime(lock)} ET, ${Math.round(lockMs / 60_000)} min before the open`;
  const prog = (now - closure.closeAt) / (closure.openAt - closure.closeAt);
  if (now < closure.closeAt) return { lock, label: "Weekend starts in", big: dur(closure.closeAt - now), sub: `Friday close ${etTime(closure.closeAt)} ET`, prog: 0 };
  if (now < lock) return { lock, label: "Forecast locks in", big: dur(lock - now), sub: lockAt, prog };
  if (now < closure.openAt) return { lock, label: "Locked. Market opens in", big: dur(closure.openAt - now), sub: "Scored against the real open", prog };
  return { lock, label: "Market is open", big: "Open", sub: "Waiting for opening quotes to score", prog: 1 };
}

function LockPanel({ closure, now, lockMs, receipt, empty }: { closure: MarketClosure; now: number; lockMs: number; receipt: ReactNode; empty: boolean }) {
  const armed = useArmed();
  const state = lockState(closure, now, lockMs);
  const lockPct = ((state.lock - closure.closeAt) / (closure.openAt - closure.closeAt)) * 100;
  return (
    <div className="lk">
      <small>{state.label}</small>
      <div className="cd-big mono">
        <Roll value={nb(state.big)} />
      </div>
      <p className="cd-sub">{state.sub}</p>
      {empty && <p className="cd-sub dimmer">Nothing to lock: no Friday close recorded.</p>}
      <div className="tl" aria-hidden>
        <span className="ln" />
        <span className="pr" style={{ width: armed ? `${Math.max(0, Math.min(1, state.prog)) * 100}%` : 0 }} />
        <span className="pt" style={{ left: 0 }} />
        <span className="pt lock" style={{ left: `${lockPct}%` }} />
        <span className="pt" style={{ left: "100%" }} />
        <span className="lb t" style={{ left: `${lockPct}%` }}>
          Lock {etTime(state.lock)}
        </span>
        <span className="lb l" style={{ left: 0 }}>
          {weekday(closure.closeAt)} {etTime(closure.closeAt)} close
        </span>
        <span className="lb r" style={{ left: "100%" }}>
          {weekday(closure.openAt)} {etTime(closure.openAt)} open
        </span>
      </div>
      {receipt && <div className="rc">{receipt}</div>}
    </div>
  );
}

function ProofLinks({ signature, path }: { signature: string | null; path: string }) {
  return (
    <div className="rc-l">
      {signature && (
        <a href={`https://solscan.io/tx/${signature}`} target="_blank" rel="noopener noreferrer">
          Memo on Solscan{ICON.ext}
        </a>
      )}
      <a href={path} target="_blank" rel="noopener noreferrer">
        {ICON.file}Payload
      </a>
    </div>
  );
}

function Receipt({ weekend, signing, lockMs, commitBase }: { weekend: WeekendResult; signing: boolean; lockMs: number; commitBase: string }) {
  const { commit, closure, phase } = weekend;
  const live = phase === "live";
  const path = commitBase + closure.closeDate;
  if (!commit) {
    if (live && signing) {
      const lock = closure.openAt - lockMs;
      return (
        <div className="rc-s lock">
          {ICON.lock}
          <span>
            <b>
              Locks {weekday(lock)} {etTime(lock)} ET
            </b>
            , then hashed into a Solana memo.
          </span>
        </div>
      );
    }
    return (
      <div className="rc-s">
        {ICON.info}
        <span>
          <b>No commit this weekend.</b> Scored from recorded prices.
        </span>
      </div>
    );
  }
  const confirmed = commit.status === "confirmed";
  if (confirmed && commit.landedBeforeOpen === false) {
    return (
      <>
        <div className="rc-s">
          {ICON.warn}
          <span>
            <b>Memo landed after the open.</b> Scored from recorded prices.
          </span>
        </div>
        <ProofLinks signature={commit.signature} path={path} />
      </>
    );
  }
  if (!confirmed || commit.landedBeforeOpen === null) {
    if (phase !== "scored") {
      return (
        <div className="rc-s lock">
          {ICON.lock}
          <span>
            <b>Locked.</b> {commit.status === "failed" ? "Commit retrying until the open." : "Writing the hash to Solana."}
          </span>
        </div>
      );
    }
    return (
      <div className="rc-s">
        {ICON.warn}
        <span>
          <b>Commit not confirmed in time.</b> Scored from recorded prices.
        </span>
      </div>
    );
  }
  return (
    <>
      <div className="rc-s ok">
        {ICON.ok}
        <span>
          <b>Committed before the open.</b> {commit.count} forecasts ·{" "}
          <span className="mono" data-tip={`SHA-256 locked at ${etTime(commit.lockAt)} ET`} tabIndex={0}>
            {shortHash(commit.sha256)}
          </span>
        </span>
      </div>
      <ProofLinks signature={commit.signature} path={path} />
    </>
  );
}

function LiveEmpty({ weekend }: { weekend: WeekendResult | undefined }) {
  if (!weekend) {
    return (
      <p className="lv-e">
        {ICON.info}
        <span>Implied opens appear after Friday&apos;s close.</span>
      </p>
    );
  }
  if (!weekend.closeRecorded) {
    return (
      <p className="lv-e" role="status">
        {ICON.warn}
        <span>
          <b>No Friday close recorded.</b> No prices were recorded around the {weekday(weekend.closure.closeAt)} {etTime(weekend.closure.closeAt)}{" "}
          ET close, so this weekend has no baseline and will not be forecast or scored.
        </span>
      </p>
    );
  }
  if (!weekend.rows.length) {
    return (
      <p className="lv-e" role="status">
        {ICON.warn}
        <span>
          <b>No recent token prices.</b> Nothing was recorded lately, so there is no live forecast right now.
        </span>
      </p>
    );
  }
  return (
    <p className="lv-e" role="status">
      {ICON.info}
      <span>{excludedSummary(weekend.rows, "No forecast yet")}</span>
    </p>
  );
}

function ThisWeekend({
  weekend,
  closure,
  serverNow,
  images,
  lockMs,
  receipt,
}: {
  weekend: WeekendResult | undefined;
  closure: MarketClosure | null;
  serverNow: number;
  images: Record<string, string>;
  lockMs: number;
  receipt: ReactNode;
}) {
  const now = useNow(serverNow);
  const pending = weekend ? weekend.rows.filter((row): row is PendingRow => row.status === "pending") : [];
  const liquid = pending.filter((row) => row.liquid);
  const shown = (liquid.length ? liquid : pending).slice(0, 8);
  const asOf = shown.reduce((latest, row) => Math.max(latest, row.tokenLatestAt), 0);
  const locked = weekend ? now >= weekend.closure.openAt - lockMs : false;
  return (
    <section className={`card tw${weekend ? " on" : ""}`} aria-labelledby="twH">
      <div className="card-h">
        <h2 id="twH">
          {weekend && <i className="lv-dot" aria-hidden />}
          {weekend ? "This weekend" : "Next weekend"}
        </h2>
        <span>{closure ? formatClosureWindow(closure) : "No weekend scheduled"}</span>
      </div>
      <div className="tw-b">
        {closure && <LockPanel closure={closure} now={now} lockMs={lockMs} receipt={receipt} empty={weekend?.closeRecorded === false} />}
        <div className="tw-r">
          <div className="tw-h">
            <span>{locked ? "Locked forecast" : "Implied Monday open"}</span>
            {shown.length > 0 && <span>Token prices as of {etTime(asOf)} ET</span>}
          </div>
          {shown.length ? (
            <div className="hist lv">
              <div className="th">
                <span>Company</span>
                <span className="r hide-s">Friday close</span>
                <span className="r">Implied open</span>
                <span className="r">Implied move</span>
              </div>
              {shown.map((row) => (
                <div className="hr" key={row.mint}>
                  <span className="co">
                    <Logo ticker={row.ticker} image={images[row.mint]} size={22} />
                    <span className="nm">
                      <b>{row.ticker}</b>
                    </span>
                  </span>
                  <span className="r mono hide-s">{usd(row.fridayClose)}</span>
                  <span className="r mono tokc">{usd(row.impliedOpen)}</span>
                  <span className="r">
                    <Move value={row.impliedMovePct} outline />
                  </span>
                </div>
              ))}
            </div>
          ) : (
            <LiveEmpty weekend={weekend} />
          )}
        </div>
      </div>
    </section>
  );
}

const PL = 40;
const PB = 34;
const PT = 10;
const PR = 12;
const MAX_CHART = 440;

interface Highlight {
  mint: string;
  fromChart: boolean;
}

function Scatter({
  rows,
  hits,
  highlight,
  onHighlight,
  onOpen,
}: {
  rows: ScoredRow[];
  hits: number;
  highlight: Highlight | null;
  onHighlight: (h: Highlight | null) => void;
  onOpen: (row: ScoredRow) => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const svg = useRef<SVGSVGElement>(null);
  const [done, setDone] = useState(false);
  const [width, setWidth] = useState(MAX_CHART);

  useEffect(() => {
    const timer = window.setTimeout(() => setDone(true), rows.length * 8 + 700);
    return () => window.clearTimeout(timer);
  }, [rows.length]);

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const observer = new ResizeObserver(() => setWidth(el.clientWidth || MAX_CHART));
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  if (!rows.length) return <div className="nochart">No scored companies to plot yet.</div>;

  const S = Math.max(240, Math.min(width, MAX_CHART));
  const { domain, ticks } = scatterAxis(rows.flatMap((row) => [row.impliedMovePct, row.actualMovePct]));
  const bound = domain[1];
  const iw = S - PL - PR;
  const ih = S - PT - PB;
  const diag = bound * 0.55;
  const clamp = (v: number) => Math.max(-bound, Math.min(bound, v));
  const x = (v: number) => PL + ((clamp(v) + bound) / (2 * bound)) * iw;
  const y = (v: number) => PT + (1 - (clamp(v) + bound) / (2 * bound)) * ih;
  const points = rows.map((row) => ({
    row,
    px: x(row.impliedMovePct),
    py: y(row.actualMovePct),
    off: Math.abs(row.impliedMovePct) > bound || Math.abs(row.actualMovePct) > bound,
  }));
  const offScale = points.filter((p) => p.off).length;
  const label = (t: number) => `${t > 0 ? "+" : t < 0 ? "−" : ""}${Math.abs(t)}%`;
  const active = highlight ? points.find((p) => p.row.mint === highlight.mint) : undefined;

  const near = (event: ReactPointerEvent | ReactMouseEvent) => {
    const box = svg.current?.getBoundingClientRect();
    if (!box) return undefined;
    const mx = ((event.clientX - box.left) / box.width) * S;
    const my = ((event.clientY - box.top) / box.height) * S;
    let best: (typeof points)[number] | undefined;
    let bestD = 18 * 18;
    for (const p of points) {
      const d = (p.px - mx) ** 2 + (p.py - my) ** 2;
      if (d < bestD) {
        bestD = d;
        best = p;
      }
    }
    return best;
  };

  const tipLeft = active ? (active.px + 14 + 180 > S ? active.px - 194 : active.px + 14) : 0;
  const tipTop = active ? Math.max(0, Math.min(active.py - 10, S - 130)) : 0;
  const r = active?.row;

  return (
    <div className="scb" ref={box}>
      <svg
        ref={svg}
        className={`sc${active ? " dim hov" : ""}`}
        width={S}
        height={S}
        viewBox={`0 0 ${S} ${S}`}
        role="img"
        aria-label={`Scatter of implied versus actual Monday move for ${rows.length} companies. ${hits} had the direction right.`}
        style={{ cursor: active ? "pointer" : undefined }}
        onPointerMove={(event) => {
          const p = near(event);
          onHighlight(p ? { mint: p.row.mint, fromChart: true } : null);
        }}
        onPointerLeave={() => onHighlight(null)}
        onClick={(event) => {
          const p = near(event);
          if (p) onOpen(p.row);
        }}
      >
        <g className="grid">
          {ticks.map((t) => (
            <g key={t}>
              <line x1={x(t)} x2={x(t)} y1={PT} y2={PT + ih} />
              <line x1={PL} x2={PL + iw} y1={y(t)} y2={y(t)} />
            </g>
          ))}
        </g>
        <line className="ax" x1={x(0)} x2={x(0)} y1={PT} y2={PT + ih} />
        <line className="ax" x1={PL} x2={PL + iw} y1={y(0)} y2={y(0)} />
        <line className="yx" x1={x(-bound)} y1={y(-bound)} x2={x(bound)} y2={y(bound)} />
        <text className="yl" transform={`translate(${x(diag)} ${y(diag)}) rotate(-45)`} dy={-6} textAnchor="middle">
          Implied = actual
        </text>
        {ticks.map((t) => (
          <g key={t}>
            <text x={x(t)} y={PT + ih + 15} textAnchor="middle">
              {label(t)}
            </text>
            <text x={PL - 6} y={y(t) + 3} textAnchor="end">
              {label(t)}
            </text>
          </g>
        ))}
        <text className="al" x={PL + iw / 2} y={S - 2} textAnchor="middle">
          Implied by weekend token move
        </text>
        <text className="al" transform={`translate(9 ${PT + ih / 2}) rotate(-90)`} textAnchor="middle">
          Actual Monday open
        </text>
        <line className="cx" x1={active?.px ?? 0} x2={active?.px ?? 0} y1={PT} y2={PT + ih} />
        <line className="cx" x1={PL} x2={PL + iw} y1={active?.py ?? 0} y2={active?.py ?? 0} />
        {points.map((p, i) => (
          <g key={p.row.mint} className={`pt${done ? " done" : ""}${active === p ? " on" : ""}${p.off ? " off" : ""}`} style={{ "--i": i } as CSSProperties}>
            {p.row.directionCorrect ? (
              <circle className="hit" cx={p.px.toFixed(1)} cy={p.py.toFixed(1)} r={4.2} />
            ) : (
              <path
                className="miss"
                d={`M${(p.px - 3.6).toFixed(1)} ${(p.py - 3.6).toFixed(1)}l7.2 7.2M${(p.px - 3.6).toFixed(1)} ${(p.py + 3.6).toFixed(1)}l7.2 -7.2`}
              />
            )}
          </g>
        ))}
      </svg>
      <div className={`sct${r ? " on" : ""}`} style={{ left: tipLeft, top: tipTop }} aria-hidden>
        {r && (
          <>
            <b>{r.assetName}</b>
            <em>{r.ticker}</em>
            <div>
              <span>Implied</span>
              <span className={r.impliedMovePct >= 0 ? "up" : "down"}>
                {r.impliedMovePct >= 0 ? "▲" : "▼"} {pct(r.impliedMovePct)}
              </span>
            </div>
            <div>
              <span>Actual</span>
              <span className={r.actualMovePct >= 0 ? "up" : "down"}>
                {r.actualMovePct >= 0 ? "▲" : "▼"} {pct(r.actualMovePct)}
              </span>
            </div>
            <div>
              <span>Error</span>
              <span>{sPts(r.errorPct)}</span>
            </div>
            <div>
              <span>Direction</span>
              <span className={r.directionCorrect ? "up" : "down"}>{r.directionCorrect ? "✓ right" : "✗ wrong"}</span>
            </div>
          </>
        )}
      </div>
      <div className="legend">
        <span>
          <svg viewBox="0 0 14 10" aria-hidden>
            <circle cx="7" cy="5" r="4" fill="var(--up)" stroke="none" />
          </svg>
          ✓ Direction right
        </span>
        <span>
          <svg viewBox="0 0 14 10" aria-hidden>
            <path d="M3.5 1.5l7 7M3.5 8.5l7-7" stroke="var(--down)" strokeWidth="2" />
          </svg>
          ✗ Direction wrong
        </span>
        <span>
          <svg viewBox="0 0 14 10" aria-hidden>
            <path d="M0 5h14" stroke="var(--tok)" strokeDasharray="3 3" />
          </svg>
          Implied = actual
        </span>
        {offScale > 0 && (
          <span>
            <svg viewBox="0 0 14 10" aria-hidden>
              <circle cx="7" cy="5" r="3.5" fill="none" stroke="var(--muted)" strokeWidth="1.5" />
            </svg>
            {offScale} beyond ±{bound}%, pinned to edge
          </span>
        )}
      </div>
    </div>
  );
}

type SortKey = "liq" | "ticker" | "fc" | "io" | "ao" | "im" | "am" | "err" | "dir";
type Filter = "liquid" | "all" | "hits" | "miss";

const COLS: { key: Exclude<SortKey, "liq">; label: string; cls: string; get: (r: ScoredRow) => number | string }[] = [
  { key: "ticker", label: "Company", cls: "", get: (r) => r.ticker },
  { key: "fc", label: "Friday close", cls: "r hide-m hide-s", get: (r) => r.fridayClose },
  { key: "io", label: "Implied open", cls: "r hide-s", get: (r) => r.impliedOpen },
  { key: "ao", label: "Actual open", cls: "r hide-m hide-s", get: (r) => r.actualOpen },
  { key: "im", label: "Implied move", cls: "r", get: (r) => Math.abs(r.impliedMovePct) },
  { key: "am", label: "Actual move", cls: "r", get: (r) => Math.abs(r.actualMovePct) },
  { key: "err", label: "Error", cls: "r hide-s", get: (r) => Math.abs(r.errorPct) },
  { key: "dir", label: "Direction", cls: "r", get: (r) => (r.directionCorrect ? 1 : 0) },
];

const SORTS: readonly (readonly [SortKey, string])[] = [
  ["liq", "Liquidity"],
  ["err", "Smallest error"],
  ["im", "Largest implied move"],
  ["am", "Largest actual move"],
  ["ticker", "Name"],
];

const ascendingFirst = (key: SortKey) => key === "ticker" || key === "err";

function Ruler({ row }: { row: ScoredRow }) {
  const values = [row.fridayClose, row.impliedOpen, row.actualOpen];
  const lo = Math.min(...values);
  const hi = Math.max(...values);
  const pad = (hi - lo) * 0.18 || hi * 0.002;
  const w = 400;
  const x = (v: number) => 24 + ((v - lo + pad) / (hi - lo + 2 * pad)) * (w - 48);
  const mark = (v: number, cls: string, label: string, ty: number) => (
    <g key={cls}>
      <circle className={cls} cx={x(v)} cy={40} r={6} />
      <text x={x(v)} y={ty} textAnchor="middle">
        {label}
      </text>
    </g>
  );
  const impliedBelow = row.impliedOpen > row.actualOpen === row.impliedOpen > row.fridayClose;
  return (
    <svg
      className="ruler"
      viewBox={`0 0 ${w} 84`}
      role="img"
      aria-label={`Friday close ${usd(row.fridayClose)}, implied open ${usd(row.impliedOpen)}, actual open ${usd(row.actualOpen)}`}
    >
      <line className="ax" x1={12} x2={w - 12} y1={40} y2={40} />
      <line className="seg" x1={x(row.fridayClose)} x2={x(row.impliedOpen)} y1={40} y2={40} style={{ stroke: "var(--tok)" }} />
      {mark(row.fridayClose, "fc", `Fri ${usd(row.fridayClose)}`, 76)}
      {mark(row.actualOpen, "ao", `Actual ${usd(row.actualOpen)}`, 18)}
      {mark(row.impliedOpen, "io", `Implied ${usd(row.impliedOpen)}`, impliedBelow ? 76 : 18)}
    </svg>
  );
}

function Drawer({ row, weekend, images, onClose }: { row: ScoredRow | null; weekend: WeekendResult | undefined; images: Record<string, string>; onClose: () => void }) {
  const close = useRef<HTMLButtonElement>(null);
  const [shown, setShown] = useState<ScoredRow | null>(row);
  if (row && row !== shown) setShown(row);

  useEffect(() => {
    if (!row) return;
    const timer = window.setTimeout(() => close.current?.focus({ preventScroll: true }), 60);
    return () => window.clearTimeout(timer);
  }, [row]);

  const r = row ?? shown;
  return (
    <>
      <aside className={`drawer${row ? " on" : ""}`} aria-hidden={!row} inert={!row} aria-label="Company result" role="dialog">
        {r && weekend && (
          <div className="dr-in" key={r.mint}>
            <div className="dr-h">
              <Logo ticker={r.ticker} image={images[r.mint]} size={40} />
              <div>
                <b>{r.assetName}</b>
                <em>
                  {r.ticker} · {formatClosureRange(weekend.closure)}
                </em>
              </div>
              <button ref={close} type="button" className="x" aria-label="Close details" onClick={onClose}>
                <svg viewBox="0 0 16 16" aria-hidden>
                  <path d="m4 4 8 8M12 4l-8 8" />
                </svg>
              </button>
            </div>
            <div className="dr-n">
              <div>
                <small>Friday close</small>
                <b>
                  <Roll value={usd(r.fridayClose)} />
                </b>
              </div>
              <div>
                <small>Implied open</small>
                <b className="tokc">
                  <Roll value={usd(r.impliedOpen)} />
                </b>
              </div>
              <div>
                <small>Actual open</small>
                <b>
                  <Roll value={usd(r.actualOpen)} />
                </b>
              </div>
            </div>
            <div className="dr-c">
              <div className="dr-ch">
                <span>Where each price landed</span>
                <span className="leg">
                  <i style={{ background: "var(--tok)" }} />
                  Weekend move
                </span>
              </div>
              <Ruler row={r} />
            </div>
            <div className="dr-m">
              <div>
                Implied move <Move value={r.impliedMovePct} outline />
              </div>
              <div>
                Actual move <Move value={r.actualMovePct} />
              </div>
              <div>
                Error{" "}
                <b className="mono" style={{ color: "var(--text)" }}>
                  {sPts(r.errorPct)}
                </b>
              </div>
              <div>
                Direction <Direction hit={r.directionCorrect} />
              </div>
            </div>
            <div className="dr-t">
              <div className="dr-ch">
                <span>Token used</span>
                <span>
                  Liquidity {compactUsd(r.liquidityUsd)}
                  {r.liquid ? "" : " · thin, not counted"}
                </span>
              </div>
              <div className="tk one">
                <span className="tk-i">
                  <IssuerLogo name={r.issuerName} size={20} />
                  <b>{r.issuerName}</b>
                  <em>{r.tokenSymbol}</em>
                </span>
                <a
                  className="trade"
                  href={`https://solscan.io/token/${r.mint}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label={`View ${r.tokenSymbol} mint on Solscan`}
                >
                  {r.mint.slice(0, 4)}…{r.mint.slice(-4)}
                  {ICON.ext}
                </a>
              </div>
            </div>
            <p className="dr-f">
              {r.issuerCount > 1 ? `Most liquid of ${r.issuerCount} issuers' tokens. ` : ""}Data by Coingecko.
            </p>
          </div>
        )}
      </aside>
      <div className={`scrim${row ? " on" : ""}`} onClick={onClose} aria-hidden />
    </>
  );
}

export function WeekendView({ weekends, nextClosure, serverNow, signing, images, lockMs, commitBase, commitVersion }: WeekendViewProps) {
  const scored = useMemo(() => weekends.filter((w) => w.phase === "scored"), [weekends]);
  const open = weekends.find((w) => w.phase !== "scored");
  const [index, setIndex] = useState(0);
  const [filter, setFilter] = useState<Filter>("liquid");
  const [sort, setSort] = useState<SortKey>("liq");
  const [dir, setDir] = useState(-1);
  const [query, setQuery] = useState("");
  const [highlight, setHighlight] = useState<Highlight | null>(null);
  const [drawer, setDrawer] = useState<ScoredRow | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const lastFocus = useRef<HTMLElement | null>(null);

  usePageShortcuts([
    ["/", "Filter companies"],
    ["Esc", "Close details"],
  ]);

  const current = scored[index];
  const rows = useMemo(() => (current ? current.rows.filter((r): r is ScoredRow => r.status === "scored") : []), [current]);
  const liquid = rows.filter((r) => r.liquid);
  const counts: Record<Filter, number> = {
    all: rows.length,
    liquid: liquid.length,
    hits: liquid.filter((r) => r.directionCorrect).length,
    miss: liquid.filter((r) => !r.directionCorrect).length,
  };

  const list = useMemo(() => {
    const q = query.trim().toLowerCase();
    const col = COLS.find((c) => c.key === sort);
    const key = sort === "liq" || !col ? (r: ScoredRow) => r.liquidityUsd ?? 0 : col.get;
    return rows
      .filter((r) => {
        if (filter !== "all" && !r.liquid) return false;
        if (filter === "hits" && !r.directionCorrect) return false;
        if (filter === "miss" && r.directionCorrect) return false;
        return !q || r.ticker.toLowerCase().includes(q) || r.assetName.toLowerCase().includes(q) || r.tokenSymbol.toLowerCase().includes(q);
      })
      .sort((a, b) => {
        const ka = key(a);
        const kb = key(b);
        return (typeof ka === "string" ? ka.localeCompare(String(kb)) : ka - Number(kb)) * dir;
      });
  }, [rows, filter, sort, dir, query]);

  const openDrawer = (row: ScoredRow) => {
    lastFocus.current = document.activeElement as HTMLElement | null;
    setHighlight(null);
    setDrawer(row);
  };
  const closeDrawer = () => {
    setDrawer(null);
    lastFocus.current?.focus?.({ preventScroll: true });
  };

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        if (drawer) closeDrawer();
        input.current?.blur();
        return;
      }
      const target = event.target as HTMLElement;
      if (target.matches("input, textarea, select") || target.isContentEditable) return;
      if (event.key === "/" && !event.metaKey && !event.ctrlKey) {
        event.preventDefault();
        input.current?.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const setSortKey = (key: SortKey, toggle: boolean) => {
    if (toggle && sort === key) setDir((d) => -d);
    else {
      setSort(key);
      setDir(ascendingFirst(key) ? 1 : -1);
    }
  };

  const excluded = current ? excludedSummary(current.rows) : null;
  const countdownClosure = open?.closure ?? nextClosure;

  return (
    <>
      <ThisWeekend
        weekend={open}
        closure={countdownClosure}
        serverNow={serverNow}
        images={images}
        lockMs={lockMs}
        receipt={open && (open.commit || signing) ? <Receipt weekend={open} signing={signing} lockMs={lockMs} commitBase={commitBase} /> : null}
      />

      <div className="sec">
        <h2>Last scored weekend</h2>
        {scored.length > 1 ? (
          <Dropdown
            label="Weekend"
            options={scored.map((w, i) => [i, formatClosureRange(w.closure)] as const)}
            value={index}
            onChange={(v) => {
              setIndex(v);
              setHighlight(null);
            }}
          />
        ) : (
          <p>{current ? formatClosureRange(current.closure) : "None yet"}</p>
        )}
      </div>
      <div className="grid2 sg">
        <div className="col">
          <Hero key={current?.closure.closeDate ?? "none"} weekend={current} />
          <section className="card" aria-labelledby="rcH">
            <div className="card-h">
              <h2 id="rcH">Onchain receipt</h2>
            </div>
            <div className="rc">
              {current ? (
                <Receipt weekend={current} signing={signing} lockMs={lockMs} commitBase={commitBase} />
              ) : (
                <div className="rc-s">
                  {ICON.info}
                  <span>Nothing scored yet.</span>
                </div>
              )}
            </div>
            {current?.commit && (
              <ol className="vf">
                <li>
                  <span>
                    Download <code>{commitBase + current.closure.closeDate}</code>
                  </span>
                </li>
                <li>
                  <span>Hash it with SHA-256</span>
                </li>
                <li>
                  <span>
                    Match the memo on Solscan:{" "}
                    <code>
                      parallax weekend-forecast v{commitVersion} {current.closure.closeDate} sha256:…
                    </code>
                  </span>
                </li>
              </ol>
            )}
          </section>
        </div>
        <section className="card" aria-labelledby="chH">
          <div className="card-h">
            <h2 id="chH">Implied vs actual move</h2>
            <span>{liquid.length} liquid companies</span>
          </div>
          <Scatter
            key={current?.closure.closeDate ?? "none"}
            rows={liquid}
            hits={current?.summary.directionHits ?? 0}
            highlight={highlight}
            onHighlight={setHighlight}
            onOpen={openDrawer}
          />
        </section>
      </div>

      <div className="sec">
        <h2 id="rsH">Results by company</h2>
        <p>{current ? `${counts.liquid} counted · ${counts.all - counts.liquid} thin` : ""}</p>
      </div>
      <div className="bar">
        <Seg
          label="Filter results"
          items={[
            { key: "liquid", label: "Liquid", count: counts.liquid },
            { key: "all", label: "All", count: counts.all },
            { key: "hits", label: "Hits", count: counts.hits },
            { key: "miss", label: "Misses", count: counts.miss },
          ]}
          value={filter}
          onChange={setFilter}
        />
        <div className="tools">
          <label className="find">
            <svg viewBox="0 0 16 16" aria-hidden>
              <circle cx="7" cy="7" r="4.6" />
              <path d="M10.5 10.5 14 14" />
            </svg>
            <input ref={input} value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Filter companies" autoComplete="off" aria-label="Filter companies" />
            <kbd>/</kbd>
          </label>
          <Dropdown label="Sort" options={SORTS} value={sort} onChange={(v) => setSortKey(v, false)} />
        </div>
      </div>
      <div className="table wt" role="region" aria-labelledby="rsH">
        <div className="th">
          {COLS.map((col) => (
            <span key={col.key} className={col.cls}>
              <button
                type="button"
                data-sort={sort === col.key ? (dir > 0 ? "ascending" : "descending") : "none"}
                aria-label={sort === col.key ? `Sort by ${col.label}, ${dir > 0 ? "ascending" : "descending"}` : `Sort by ${col.label}`}
                onClick={() => setSortKey(col.key, true)}
              >
                {col.label}
                <svg viewBox="0 0 16 16" aria-hidden>
                  <path d="m4.5 6.5 3.5 3.5 3.5-3.5" />
                </svg>
              </button>
            </span>
          ))}
        </div>
        <div>
          {list.length ? (
            list.map((r, i) => (
              <div className="wrw" key={r.mint} style={{ "--i": Math.min(i, 16) } as CSSProperties}>
                <button
                  type="button"
                  className={`wr${highlight?.fromChart && highlight.mint === r.mint ? " hl" : ""}`}
                  aria-label={`${r.assetName}: implied ${pct(r.impliedMovePct)}, actual ${pct(r.actualMovePct)}, direction ${r.directionCorrect ? "right" : "wrong"}. Open details`}
                  onClick={() => openDrawer(r)}
                  onMouseEnter={() => r.liquid && setHighlight({ mint: r.mint, fromChart: false })}
                  onMouseLeave={() => setHighlight(null)}
                  onFocus={() => r.liquid && setHighlight({ mint: r.mint, fromChart: false })}
                  onBlur={() => setHighlight(null)}
                >
                  <span className="co">
                    <Logo ticker={r.ticker} image={images[r.mint]} size={30} />
                    <span className="nm">
                      <b>{r.assetName}</b>
                      <em>
                        {r.ticker}
                        {r.tokenSymbol !== r.ticker ? ` · ${r.tokenSymbol}` : ""} · {r.issuerName}
                        {r.issuerCount > 1 ? ` +${r.issuerCount - 1}` : ""}
                        {!r.liquid && <span className="thin">thin</span>}
                      </em>
                    </span>
                  </span>
                  <span className="r mono hide-m hide-s">{usd(r.fridayClose)}</span>
                  <span className="r mono tokc hide-s">{usd(r.impliedOpen)}</span>
                  <span className="r mono hide-m hide-s">{usd(r.actualOpen)}</span>
                  <span className="r">
                    <Move value={r.impliedMovePct} outline />
                  </span>
                  <span className="r">
                    <Move value={r.actualMovePct} />
                  </span>
                  <span className="r mono dim hide-s">{sPts(r.errorPct)}</span>
                  <span className="r">
                    <Direction hit={r.directionCorrect} />
                  </span>
                </button>
              </div>
            ))
          ) : (
            <div className="empty">
              <b>{current ? "No companies match." : "Nothing scored yet."}</b>
              <span>{current ? "Try another filter." : "Results land after the next Monday open."}</span>
            </div>
          )}
        </div>
        <div className="more">
          {list.length} of {counts.all} companies{filter === "all" ? " · thin ones not counted" : ""}
        </div>
      </div>
      {excluded && <p className="foot-note">{excluded}</p>}

      {scored.length > 1 && (
        <>
          <div className="sec">
            <h2 id="hsH">Track record</h2>
          </div>
          <div className="table hist" role="region" aria-labelledby="hsH" style={{ marginTop: 14 }}>
            <div className="th">
              <span>Weekend</span>
              <span className="r">Direction right</span>
              <span className="r">Median error</span>
              <span className="r">Assets</span>
            </div>
            {scored.map((w) => (
              <div className="hr" key={w.closure.closeDate}>
                <span>{formatClosureRange(w.closure)}</span>
                <span className="r mono">{pc(w.summary.directionHitPct)}</span>
                <span className="r mono">{pts(w.summary.medianAbsErrorPct)}</span>
                <span className="r mono">{w.summary.scored}</span>
              </div>
            ))}
          </div>
        </>
      )}

      <Drawer row={drawer} weekend={current} images={images} onClose={closeDrawer} />
      <DataTip />
    </>
  );
}
