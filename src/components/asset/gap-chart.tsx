"use client";

import { type KeyboardEvent, type PointerEvent, useEffect, useLayoutEffect, useRef, useState } from "react";
import { pct, isUp } from "@/components/app/fmt";
import { IssuerLogo } from "@/components/app/logo";
import { Roll } from "@/components/app/roll";
import { toast } from "@/components/app/toast";
import { BUCKET_MS, type BucketPoint, formatEtTick, HOLE_MS, HOUR_MS, type RangeOption, sessionName, type ShadeRange } from "./history-logic";

export interface ChartSeries {
  mint: string;
  issuerName: string;
  latestGap: number | null;
  pts: BucketPoint[];
}

interface GapChartProps {
  series: ChartSeries[];
  ranges: RangeOption[];
  bands: ShadeRange[];
  sessions: Record<number, string>;
  now: number;
  openLabel: string;
}

const STYLES = [
  { c: "var(--tok)", d: "" },
  { c: "var(--muted)", d: "" },
  { c: "var(--muted)", d: "5 4" },
  { c: "var(--muted)", d: "1.5 3" },
];
const PAD = { l: 6, r: 48, t: 10, b: 26 };
const FULL_HOURS = 72;

type Point = [number, number];

function smooth(points: Point[]): string {
  const f = (n: number) => n.toFixed(1);
  if (points.length === 1) return `M${f(points[0][0])},${f(points[0][1])}h.1`;
  let d = `M${f(points[0][0])},${f(points[0][1])}`;
  for (let i = 1; i < points.length; i++) {
    const p0 = points[i - 2] ?? points[i - 1];
    const p1 = points[i - 1];
    const p2 = points[i];
    const p3 = points[i + 1] ?? p2;
    const k = 0.18;
    d += `C${f(p1[0] + (p2[0] - p0[0]) * k)},${f(p1[1] + (p2[1] - p0[1]) * k)} ${f(p2[0] - (p3[0] - p1[0]) * k)},${f(p2[1] - (p3[1] - p1[1]) * k)} ${f(p2[0])},${f(p2[1])}`;
  }
  return d;
}

function smoothRuns(points: BucketPoint[], x: (t: number) => number, y: (v: number) => number): string {
  const runs: Point[][] = [[]];
  points.forEach((p, i) => {
    if (i > 0 && p.t - points[i - 1].t > HOLE_MS) runs.push([]);
    runs[runs.length - 1].push([x(p.t), y(p.g)]);
  });
  return runs
    .filter((run) => run.length > 0)
    .map(smooth)
    .join("");
}

function niceTicks(lo: number, hi: number): number[] {
  const raw = (hi - lo) / 4;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw) ?? raw;
  const out: number[] = [];
  for (let v = Math.ceil(lo / step) * step; v <= hi + 1e-9; v += step) out.push(Number(v.toFixed(6)));
  return out;
}

const etHour = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", hour: "numeric", hourCycle: "h23" });
const etClock = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });

function nearestKey(keys: number[], t: number): number {
  let lo = 0;
  let hi = keys.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (keys[mid] < t) lo = mid;
    else hi = mid;
  }
  return Math.abs(keys[lo] - t) <= Math.abs(keys[hi] - t) ? keys[lo] : keys[hi];
}

const signedAxis = (v: number) => `${v > 0 ? "+" : v < 0 ? "−" : ""}${Math.abs(v).toFixed(1)}%`;

interface Inspect {
  k: number;
  t: number;
  hole: boolean;
  fresh: boolean;
}

export function GapChart({ series, ranges, bands, sessions, now, openLabel }: GapChartProps) {
  const [hours, setHours] = useState(ranges.length ? ranges[ranges.length - 1].hours : FULL_HOURS);
  const [hidden, setHidden] = useState<ReadonlySet<string>>(new Set());
  const [width, setWidth] = useState(0);
  const [inspect, setInspect] = useState<Inspect | null>(null);
  const keyIndex = useRef(-1);
  const box = useRef<HTMLDivElement>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const tipRef = useRef<HTMLDivElement>(null);
  const seg = useRef<HTMLDivElement>(null);
  const ind = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const observer = new ResizeObserver(() => setWidth(el.clientWidth));
    observer.observe(el);
    setWidth(el.clientWidth);
    return () => observer.disconnect();
  }, []);

  useLayoutEffect(() => {
    const button = seg.current?.querySelector<HTMLElement>('[aria-pressed="true"]');
    if (!button || !ind.current) return;
    ind.current.style.width = `${button.offsetWidth}px`;
    ind.current.style.transform = `translateX(${button.offsetLeft}px)`;
  }, [hours, width]);

  const styled = series.map((s, i) => ({ ...s, sty: STYLES[i % STYLES.length], on: !hidden.has(s.mint) }));
  const from = now - hours * HOUR_MS;
  const to = now;
  const live = styled.map((s) => ({ ...s, vis: s.pts.filter((p) => p.t >= from) })).filter((s) => s.vis.length > 0);

  const W = Math.max(280, width);
  const H = W < 520 ? 220 : 300;
  const plotW = W - PAD.l - PAD.r;
  const vals = live.flatMap((s) => s.vis.map((p) => p.g));
  let lo = Math.min(0, ...vals);
  let hi = Math.max(0, ...vals);
  const pad = (hi - lo) * 0.08 || 0.2;
  lo -= pad;
  hi += pad;
  const x = (t: number) => PAD.l + ((t - from) / (to - from)) * plotW;
  const y = (v: number) => PAD.t + (H - PAD.t - PAD.b) * (1 - (v - lo) / (hi - lo));
  const keys = [...new Set(live.flatMap((s) => s.vis.map((p) => p.k)))].sort((a, b) => a - b);
  const mid = (k: number) => Math.min(k + BUCKET_MS / 2, now);

  function holeAt(t: number): boolean {
    const mids = keys.map(mid);
    const i = mids.findIndex((m) => m > t);
    return i > 0 && mids[i] - mids[i - 1] > HOLE_MS && t > mids[i - 1] + BUCKET_MS / 2 && t < mids[i] - BUCKET_MS / 2;
  }

  const xs = inspect ? (inspect.hole ? x(inspect.t) : x(mid(inspect.k))) : 0;

  useLayoutEffect(() => {
    const svg = svgRef.current;
    const tip = tipRef.current;
    if (!inspect || !svg || !tip) return;
    const rect = svg.getBoundingClientRect();
    const px = (xs / W) * rect.width;
    const tw = tip.offsetWidth;
    const left = Math.max(0, px + 16 + tw > rect.width ? px - tw - 16 : px + 16);
    if (inspect.fresh) tip.style.transition = "none";
    tip.style.transform = `translateX(${left.toFixed(0)}px)`;
    if (inspect.fresh) {
      void tip.offsetWidth;
      tip.style.transition = "";
    }
  }, [inspect, xs, W]);

  function show(t: number, k: number, hole: boolean) {
    setInspect((prev) => ({ k, t, hole, fresh: prev === null }));
  }

  function onPointerMove(event: PointerEvent<SVGSVGElement>) {
    if (!keys.length) return;
    const rect = event.currentTarget.getBoundingClientRect();
    const t = from + ((((event.clientX - rect.left) / rect.width) * W - PAD.l) / plotW) * (to - from);
    show(t, nearestKey(keys, t - BUCKET_MS / 2), holeAt(t));
  }

  function clear() {
    setInspect(null);
    keyIndex.current = -1;
  }

  function onKeyDown(event: KeyboardEvent<SVGSVGElement>) {
    if (event.key === "Escape") return clear();
    if ((event.key !== "ArrowLeft" && event.key !== "ArrowRight") || !keys.length) return;
    event.preventDefault();
    const step = event.key === "ArrowRight" ? 1 : -1;
    keyIndex.current = keyIndex.current < 0 ? keys.length - 1 : Math.max(0, Math.min(keys.length - 1, keyIndex.current + step));
    const k = keys[keyIndex.current];
    show(mid(k), k, false);
  }

  function toggle(mint: string) {
    const on = !hidden.has(mint);
    if (on && styled.filter((s) => s.on).length === 1) return toast("At least one issuer stays visible");
    setHidden((prev) => {
      const next = new Set(prev);
      if (on) next.add(mint);
      else next.delete(mint);
      return next;
    });
  }

  function pickRange(next: number) {
    if (next === hours) return;
    clear();
    setHours(next);
  }

  const step = hours <= 6 ? 1 : hours <= 24 ? (W < 520 ? 6 : 3) : W < 520 ? 24 : 12;
  const xTicks: number[] = [];
  let tick = Math.ceil(from / HOUR_MS) * HOUR_MS;
  for (let i = 0; i < step && Number(etHour.format(tick)) % step !== 0; i++) tick += HOUR_MS;
  for (; tick <= to; tick += step * HOUR_MS) {
    const xx = x(tick);
    if (xx > PAD.l + 16 && xx < W - PAD.r - 16) xTicks.push(tick);
  }
  const tickLabel = (t: number) => (hours > 24 ? formatEtTick(t) : etClock.format(t));

  const summary = live.length
    ? `Gap over the last ${hours} hours, 15 minute averages. ${live
        .map((s) => {
          const v = s.vis.map((p) => p.g);
          return `${s.issuerName}: latest ${pct(v[v.length - 1])}, range ${pct(Math.min(...v))} to ${pct(Math.max(...v))}`;
        })
        .join(". ")}. Shaded bands mark ${openLabel} hours.`
    : "";

  const tipTitle = inspect && !inspect.hole ? `${formatEtTick(inspect.k)}–${etClock.format(inspect.k + BUCKET_MS)} ET` : null;
  const snap = inspect?.fresh ? { transition: "opacity 100ms" } : undefined;

  return (
    <section className="panel ch" aria-labelledby="hist-h">
      <div className="ch-h">
        <h2 id="hist-h">
          Gap history<small>ET</small>
        </h2>
        {ranges.length > 1 && (
          <div className="seg" ref={seg} role="group" aria-label="Chart window">
            <span className="ind" ref={ind} />
            {ranges.map((range) => (
              <button key={range.label} type="button" aria-pressed={hours === range.hours} onClick={() => pickRange(range.hours)}>
                {range.label}
              </button>
            ))}
          </div>
        )}
      </div>
      <div className="lg" role="group" aria-label="Show or hide issuers">
        {styled.map((s) => (
          <button key={s.mint} type="button" aria-pressed={s.on} onClick={() => toggle(s.mint)}>
            <IssuerLogo name={s.issuerName} size={18} />
            <svg viewBox="0 0 18 6" aria-hidden="true">
              <path d="M1 3h16" style={{ stroke: s.sty.c, strokeWidth: 2, strokeDasharray: s.sty.d ? s.sty.d.replace("5 4", "4 3") : undefined }} />
            </svg>
            {s.issuerName}
            {s.latestGap !== null && (
              <em className={isUp(s.latestGap) ? "up" : "down"}>
                <span aria-hidden>{isUp(s.latestGap) ? "▲" : "▼"}</span>
                <Roll value={pct(s.latestGap)} />
              </em>
            )}
          </button>
        ))}
      </div>
      <div className="cv" ref={box} style={width ? undefined : { minHeight: H }}>
        {width > 0 &&
          (live.length === 0 ? (
            <div className="nochart">Not enough history yet</div>
          ) : (
            <>
              <svg
                ref={svgRef}
                className={`gc${inspect ? " hov" : ""}`}
                viewBox={`0 0 ${W} ${H}`}
                height={H}
                tabIndex={0}
                role="img"
                aria-label="Gap history chart, 15 minute averages. Use left and right arrow keys to inspect points."
                aria-describedby="chSum"
                onPointerMove={onPointerMove}
                onPointerLeave={clear}
                onBlur={clear}
                onKeyDown={onKeyDown}
              >
                <g className="bands">
                  {bands
                    .filter((band) => band.to >= from)
                    .map((band) => {
                      const a = x(Math.max(band.from, from));
                      const b = x(band.to);
                      return <rect key={band.from} x={a.toFixed(1)} y={PAD.t} width={Math.max(2, b - a).toFixed(1)} height={H - PAD.t - PAD.b} rx={2} />;
                    })}
                </g>
                {live.map((s, i) => (
                  <g key={s.mint} className={s.on ? undefined : "off"}>
                    {s.vis.slice(1).map((b, j) => {
                      const a = s.vis[j];
                      if (b.t - a.t <= HOLE_MS) return null;
                      const x1 = x(a.t);
                      const x2 = x(b.t);
                      return (
                        <g key={a.k} className="hole">
                          {i === 0 && <rect x={x1.toFixed(1)} y={0} width={(x2 - x1).toFixed(1)} height={H - PAD.b} />}
                          <line x1={x1.toFixed(1)} y1={y(a.g).toFixed(1)} x2={x2.toFixed(1)} y2={y(b.g).toFixed(1)} />
                          {i === 0 && x2 - x1 > 54 && (
                            <text x={((x1 + x2) / 2).toFixed(1)} y={16}>
                              No data
                            </text>
                          )}
                        </g>
                      );
                    })}
                  </g>
                ))}
                <g className="grid">
                  {niceTicks(lo, hi).map((v) => (
                    <g key={v}>
                      <line x1={PAD.l} x2={W - PAD.r} y1={y(v).toFixed(1)} y2={y(v).toFixed(1)} />
                      <text x={W - PAD.r + 8} y={(y(v) + 3.5).toFixed(1)}>
                        {signedAxis(v)}
                      </text>
                    </g>
                  ))}
                </g>
                <line className="zero" x1={PAD.l} x2={W - PAD.r} y1={y(0).toFixed(1)} y2={y(0).toFixed(1)} />
                {xTicks.map((t) => (
                  <text key={t} x={x(t).toFixed(1)} y={H - 8} textAnchor="middle">
                    {tickLabel(t)}
                  </text>
                ))}
                <g key={hours}>
                  {live.map((s) => (
                    <path
                      key={s.mint}
                      className={`ln ${s.sty.d ? "fade" : "anim"}${s.on ? "" : " off"}`}
                      d={smoothRuns(s.vis, x, y)}
                      pathLength={s.sty.d ? undefined : 1}
                      style={{ stroke: s.sty.c, strokeDasharray: s.sty.d || undefined }}
                    />
                  ))}
                </g>
                <line className="cx" x1={0} x2={0} y1={PAD.t} y2={H - PAD.b} style={{ transform: `translateX(${xs.toFixed(1)}px)`, ...snap }} />
                {live.map((s) => {
                  const p = inspect && !inspect.hole ? s.vis.find((q) => q.k === inspect.k) : undefined;
                  return (
                    <circle
                      key={s.mint}
                      className={`dot${s.on ? "" : " off"}${p ? "" : " nil"}`}
                      cx={0}
                      cy={0}
                      r={3.5}
                      style={{ stroke: s.sty.c, transform: p ? `translate(${x(p.t).toFixed(1)}px, ${y(p.g).toFixed(1)}px)` : undefined, ...snap }}
                    />
                  );
                })}
              </svg>
              <div className={`ctip${inspect ? " on" : ""}`} ref={tipRef} aria-hidden="true">
                <small>
                  <span className="tw">{tipTitle ? <Roll value={tipTitle} /> : "No data"}</span>
                  <i>{inspect && !inspect.hole ? sessionName(sessions[inspect.k], openLabel) : ""}</i>
                </small>
                {live
                  .filter((s) => s.on)
                  .map((s) => {
                  const p = inspect && !inspect.hole ? s.vis.find((q) => q.k === inspect.k) : undefined;
                  return (
                    <div key={s.mint}>
                      <IssuerLogo name={s.issuerName} size={18} />
                      <span>{s.issuerName}</span>
                      {p ? (
                        <b className={isUp(p.g) ? "up" : "down"}>
                          <Roll value={`${isUp(p.g) ? "▲ " : "▼ "}${pct(p.g)}`} />
                        </b>
                      ) : (
                        <b className="na">–</b>
                      )}
                    </div>
                  );
                })}
              </div>
              <p className="sr" id="chSum">
                {summary}
              </p>
            </>
          ))}
      </div>
      <div className="ch-f">
        <span>
          <span className="leg">
            <i />
            {openLabel}
          </span>
          <span>15 min avg</span>
        </span>
        <span className="leg">
          <i className="nd" />
          No data
        </span>
      </div>
    </section>
  );
}
