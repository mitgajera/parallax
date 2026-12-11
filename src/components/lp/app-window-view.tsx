"use client";

import { type CSSProperties, type PointerEvent, type ReactNode, type RefObject, useEffect, useLayoutEffect, useRef, useState } from "react";
import Link from "next/link";
import type { AssetClass } from "@/lib/domain/types";
import { formatPct } from "@/lib/format";
import { cn } from "@/lib/utils";
import { CompanyLogo } from "./company-logo";
import { useMarketOpen } from "./market-root";
import { Roll } from "./roll";

export interface WindowRowView {
  key: string;
  href: string;
  ticker: string;
  name: string;
  image: string | null;
  kind: AssetClass;
  big: boolean;
  real: string;
  token: string;
  gapPct: number;
  bps: number;
  spark: string | null;
  sparkChange: number | null;
  liquidity: string;
  issuers: number;
}

export interface WindowKpi {
  label: string;
  value: string;
  direction?: "up" | "down";
}

type Filter = "all" | "stock" | "etf" | "big";

const FILTERS: { id: Filter; label: string }[] = [
  { id: "all", label: "All" },
  { id: "stock", label: "Stocks" },
  { id: "etf", label: "ETFs" },
  { id: "big", label: "Gap over 1%" },
];

const INITIAL_TILT: CSSProperties = { transform: "translateY(70px) rotateX(26deg) scale(0.88)", opacity: 0.3 };

const arrow = (value: number) => (value >= 0 ? "▲" : "▼");
const dir = (value: number) => (value >= 0 ? "up" : "down");
const k = (value: number) => ({ "--k": value }) as CSSProperties;

function Usd({ value }: { value: string }) {
  const [whole, cents] = value.split(".");
  if (cents === undefined) return <>{value}</>;
  return (
    <>
      {whole}
      <span className="cents">.{cents}</span>
    </>
  );
}

function matches(row: WindowRowView, filter: Filter): boolean {
  if (filter === "all") return true;
  if (filter === "big") return row.big;
  return row.kind === filter;
}

function SideLink({ href, on, icon, children, count, index }: { href: string; on?: boolean; icon: ReactNode; children: ReactNode; count?: number; index: number }) {
  return (
    <Link className={on ? "on" : undefined} href={href} style={k(index)} prefetch={false}>
      <svg viewBox="0 0 24 24" aria-hidden>
        {icon}
      </svg>
      {children}
      {count !== undefined && <b>{count}</b>}
    </Link>
  );
}

function Side({ companies }: { companies: number }) {
  const items = [
    <div key="ws" style={k(0)} className="ws">
      <span className="mark">
        <i />
        <i />
      </span>
      Parallax
    </div>,
    <SideLink key="markets" index={1} href="/markets" on count={companies} icon={<><rect x="3" y="3" width="7" height="7" rx="2" /><rect x="14" y="3" width="7" height="7" rx="2" /><rect x="3" y="14" width="7" height="7" rx="2" /><rect x="14" y="14" width="7" height="7" rx="2" /></>}>
      Markets
    </SideLink>,
    <SideLink key="opps" index={2} href="/opportunities" icon={<path d="M4 17l6-6 4 4 6-8" />}>
      Opportunities
    </SideLink>,
    <SideLink key="weekend" index={3} href="/weekend" icon={<><circle cx="12" cy="12" r="8" /><path d="M12 8v4l3 2" /></>}>
      Weekend Signal
    </SideLink>,
    <SideLink key="radar" index={4} href="/radar" icon={<><circle cx="12" cy="12" r="8" /><circle cx="12" cy="12" r="3" /></>}>
      Radar
    </SideLink>,
    <SideLink key="issuers" index={5} href="/issuers" icon={<path d="M4 20h16M7 16V9M12 16V5M17 16v-4" />}>
      Issuers
    </SideLink>,
    <div key="sec" style={k(6)} className="sec">
      You
    </div>,
    <SideLink key="watch" index={7} href="/markets?class=watchlist" icon={<path d="M12 3l2.5 5.5L20 9l-4.2 3.8L17 19l-5-3-5 3 1.2-6.2L4 9l5.5-.5z" />}>
      Watchlist
    </SideLink>,
    <SideLink key="holdings" index={8} href="/holdings" icon={<><rect x="3" y="6" width="18" height="13" rx="2" /><path d="M16 12h2" /></>}>
      Holdings
    </SideLink>,
    <SideLink key="alerts" index={9} href="/alerts" icon={<path d="M6 8a6 6 0 1112 0c0 7 3 8 3 8H3s3-1 3-8" />}>
      Alerts
    </SideLink>,
  ];
  return (
    <aside className="side" aria-label="App sections">
      {items}
    </aside>
  );
}

function Spark({ path, change }: { path: string | null; change: number | null }) {
  return (
    <span className={cn("spk", change !== null && dir(change), change === null && "flat")}>
      <svg width="84" height="22" viewBox="0 0 84 22" aria-hidden>
        {path && <path className="l" pathLength={1} d={path} />}
      </svg>
      <small>{change === null ? "n/a" : `${arrow(change)} ${formatPct(change)}`}</small>
    </span>
  );
}

function Tip({ row, show, open, tipRef }: { row: WindowRowView | null; show: boolean; open: boolean; tipRef: RefObject<HTMLDivElement | null> }) {
  return (
    <div ref={tipRef} className={cn("tip", show && "show")} aria-hidden>
      {row && (
        <>
          <h4>
            <CompanyLogo ticker={row.ticker} image={row.image} size={22} />
            {row.name}
          </h4>
          <dl>
            <dt>Real share</dt>
            <dd>{row.real}</dd>
            <dt>Token, per share</dt>
            <dd style={{ color: "var(--tok)" }}>{row.token}</dd>
            <dt>Gap</dt>
            <dd className={dir(row.gapPct)}>
              {arrow(row.gapPct)} {formatPct(row.gapPct)} · {row.bps > 0 ? "+" : row.bps < 0 ? "−" : ""}
              {Math.abs(row.bps)} bps
            </dd>
            <dt>Token, 24h</dt>
            <dd className={row.sparkChange === null ? undefined : dir(row.sparkChange)}>
              {row.sparkChange === null ? "n/a" : `${arrow(row.sparkChange)} ${formatPct(row.sparkChange)}`}
            </dd>
            <dt>Issuers</dt>
            <dd>{row.issuers}</dd>
          </dl>
          <p>
            {open
              ? "Market open. This gap is live and can be checked against a Jupiter quote."
              : "Market closed. The token is drifting from the last close, so this is not a tradable gap."}
          </p>
        </>
      )}
    </div>
  );
}

export function AppWindowView({ rows, kpis, companies, closedText }: { rows: WindowRowView[]; kpis: WindowKpi[]; companies: number; closedText: string }) {
  const open = useMarketOpen();
  const [filter, setFilter] = useState<Filter>("all");
  const [tipRow, setTipRow] = useState<WindowRowView | null>(null);
  const [tipShow, setTipShow] = useState(false);
  const winRef = useRef<HTMLDivElement>(null);
  const segRef = useRef<HTMLDivElement>(null);
  const indRef = useRef<HTMLSpanElement>(null);
  const rowsRef = useRef<HTMLDivElement>(null);
  const tipRef = useRef<HTMLDivElement>(null);
  const pointer = useRef({ tx: 0, ty: 0, cx: 0, cy: 0, on: false, frame: 0, timer: 0 });

  useEffect(() => {
    const win = winRef.current;
    if (!win) return;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let settle = 0;
    const go = () => {
      if (win.classList.contains("win-go")) return;
      win.classList.add("win-go");
      settle = window.setTimeout(() => {
        rowsRef.current?.querySelectorAll<HTMLElement>(".rowwrap").forEach((wrap) => (wrap.style.transitionDelay = "0ms"));
      }, 1600);
    };
    if (reduce) {
      win.style.transform = "none";
      win.style.opacity = "1";
      go();
      return () => clearTimeout(settle);
    }
    const tilt = () => {
      const box = win.getBoundingClientRect();
      const t = Math.min(1, Math.max(0, (window.innerHeight - box.top) / (window.innerHeight * 0.8)));
      const e = 1 - Math.pow(1 - t, 3);
      win.style.transform = `translateY(${(1 - e) * 70}px) rotateX(${26 * (1 - e)}deg) scale(${0.88 + 0.12 * e})`;
      win.style.opacity = String(0.3 + 0.7 * e);
      if (t > 0.55) go();
    };
    tilt();
    window.addEventListener("scroll", tilt, { passive: true });
    window.addEventListener("resize", tilt, { passive: true });
    return () => {
      window.removeEventListener("scroll", tilt);
      window.removeEventListener("resize", tilt);
      clearTimeout(settle);
    };
  }, []);

  useLayoutEffect(() => {
    const seg = segRef.current;
    const ind = indRef.current;
    if (!seg || !ind) return;
    const place = () => {
      const button = seg.querySelector<HTMLButtonElement>('button[aria-pressed="true"]');
      if (!button) return;
      ind.style.width = `${button.offsetWidth}px`;
      ind.style.transform = `translateX(${button.offsetLeft - 2}px)`;
    };
    place();
    const observer = new ResizeObserver(place);
    observer.observe(seg);
    return () => observer.disconnect();
  }, [filter]);

  useEffect(() => {
    const state = pointer.current;
    return () => {
      cancelAnimationFrame(state.frame);
      clearTimeout(state.timer);
    };
  }, []);

  const pick = (next: Filter) => {
    rowsRef.current?.querySelectorAll<HTMLElement>(".rowwrap").forEach((wrap) => (wrap.style.transitionDelay = "0ms"));
    setFilter(next);
  };

  const loop = () => {
    const state = pointer.current;
    const tip = tipRef.current;
    state.cx += (state.tx - state.cx) * 0.22;
    state.cy += (state.ty - state.cy) * 0.22;
    if (tip) {
      tip.style.left = `${state.cx}px`;
      tip.style.top = `${state.cy}px`;
    }
    if (state.on) state.frame = requestAnimationFrame(loop);
  };

  const enter = (row: WindowRowView) => (event: PointerEvent) => {
    if (event.pointerType !== "mouse") return;
    const state = pointer.current;
    state.tx = state.cx = Math.min(window.innerWidth - 268, event.clientX + 18);
    state.ty = state.cy = Math.min(window.innerHeight - 230, event.clientY + 18);
    setTipRow(row);
    clearTimeout(state.timer);
    state.timer = window.setTimeout(() => setTipShow(true), 90);
    if (!state.on) {
      state.on = true;
      state.frame = requestAnimationFrame(loop);
    }
  };
  const move = (event: PointerEvent) => {
    const state = pointer.current;
    state.tx = Math.min(window.innerWidth - 268, event.clientX + 18);
    state.ty = Math.min(window.innerHeight - 230, event.clientY + 18);
  };
  const leave = () => {
    const state = pointer.current;
    clearTimeout(state.timer);
    setTipShow(false);
    state.on = false;
  };

  return (
    <>
      <div className="stage">
        <div ref={winRef} className="window dark win-anim" style={INITIAL_TILT}>
          <div className="chrome" aria-hidden>
            <i />
            <i />
            <i />
            <span>parallax.app/markets</span>
          </div>
          <div className="appgrid">
            <Side companies={companies} />
            <div>
              <div className="toolbar">
                <h3 style={k(0)}>Markets</h3>
                <div ref={segRef} className="seg" role="group" aria-label="Filter rows" style={k(1)}>
                  <span ref={indRef} className="ind" />
                  {FILTERS.map((option) => (
                    <button key={option.id} type="button" aria-pressed={filter === option.id} onClick={() => pick(option.id)}>
                      {option.label}
                    </button>
                  ))}
                </div>
                <span className="status" style={k(2)}>
                  <span className="pulse" />
                  <span className="swap">{open ? "NYSE open" : closedText}</span>
                </span>
              </div>
              <div className="kpis" style={kpis.length === 3 ? undefined : { gridTemplateColumns: `repeat(${kpis.length}, 1fr)` }}>
                {kpis.map((kpi, index) => (
                  <div key={kpi.label} style={k(index + 1)}>
                    <small>{kpi.label}</small>
                    <b className={kpi.direction}>
                      {kpi.direction && <span>{kpi.direction === "up" ? "▲" : "▼"}</span>}
                      <Roll value={kpi.value} />
                    </b>
                  </div>
                ))}
              </div>
              <div className="cols thead" style={k(3)}>
                <span>Company</span>
                <span>Real</span>
                <span>Token</span>
                <span>Gap</span>
                <span>Token, 24h</span>
                <span>Liquidity</span>
              </div>
              <div ref={rowsRef}>
                {rows.map((row, index) => (
                  <div
                    key={row.key}
                    className={cn("rowwrap", !matches(row, filter) && "hide")}
                    aria-hidden={matches(row, filter) ? undefined : true}
                    style={k(index + 4)}
                    onPointerEnter={enter(row)}
                    onPointerMove={move}
                    onPointerLeave={leave}
                  >
                    <Link className="row cols" href={row.href} prefetch={false} tabIndex={matches(row, filter) ? undefined : -1}>
                      <span className="co">
                        <CompanyLogo ticker={row.ticker} image={row.image} />
                        <b>{row.name}</b>
                        <em>{row.ticker}</em>
                      </span>
                      <span className="mono">
                        <Usd value={row.real} />
                      </span>
                      <span className="mono tokc">
                        <Usd value={row.token} />
                      </span>
                      <span>
                        <span className={cn("gp", row.gapPct >= 0 ? "p" : "d")} style={{ "--sd": `${index * 35}ms` } as CSSProperties}>
                          {arrow(row.gapPct)} {formatPct(row.gapPct)}
                        </span>
                      </span>
                      <Spark path={row.spark} change={row.sparkChange} />
                      <span className="mono" style={{ color: "var(--amuted)" }}>
                        {row.liquidity}
                      </span>
                    </Link>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      </div>
      <Tip row={tipRow} show={tipShow} open={open} tipRef={tipRef} />
    </>
  );
}
