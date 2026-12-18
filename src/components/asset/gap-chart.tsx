"use client";

import { useParams } from "next/navigation";
import { type KeyboardEvent, type PointerEvent, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { pct, isUp } from "@/components/app/fmt";
import { IssuerLogo } from "@/components/app/logo";
import { Roll } from "@/components/app/roll";
import { toast } from "@/components/app/toast";
import {
  DEFAULT_GAP_RANGE,
  GAP_RANGES,
  type GapHistoryWire,
  type GapRangeId,
  gapRangeSpec,
  noDataSpans,
  splitRuns,
  type TimeSpan,
  unpackGapHistory,
} from "@/lib/market-activity/gap";
import { timeTicks } from "./activity-logic";
import { BUCKET_MS, type BucketPoint, formatEtTick, HOUR_MS, type RangeOption, sessionName, type ShadeRange } from "./history-logic";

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

interface View {
  from: number;
  to: number;
  bucketMs: number;
  since: number | null;
  pts: Map<string, BucketPoint[]>;
  sessions: Record<number, string>;
  bands: TimeSpan[];
}

type Remote = { status: "loading" } | { status: "error" } | { status: "ok"; view: View; at: number };

const STYLES = [
  { c: "var(--tok)", d: "", w: 2 },
  { c: "var(--muted)", d: "", w: 1.25 },
  { c: "var(--muted)", d: "5 4", w: 1.25 },
  { c: "var(--muted)", d: "1.5 3", w: 1.25 },
  { c: "var(--muted)", d: "8 3 2 3", w: 1.25 },
];
const PAD = { l: 6, r: 48, t: 10, b: 26 };
const EDGE = 26;
const MINUTE_MS = 60_000;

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

function niceTicks(lo: number, hi: number): number[] {
  const raw = (hi - lo) / 4;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw) ?? raw;
  const out: number[] = [];
  for (let v = Math.ceil(lo / step) * step; v <= hi + 1e-9; v += step) out.push(Number(v.toFixed(6)));
  return out;
}

const etClock = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
const etDate = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", month: "short", day: "numeric" });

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
const bucketText = (ms: number) => (ms >= HOUR_MS ? `${ms / HOUR_MS}h avg` : `${ms / MINUTE_MS} min avg`);

function toView(wire: GapHistoryWire): View {
  const { series, sessions, bands } = unpackGapHistory(wire);
  return { from: wire.from, to: wire.to, bucketMs: wire.bucketMs, since: wire.since, pts: series, sessions, bands };
}

export function Segmented<T extends string>({ options, value, onChange, label }: { options: readonly { id: T; label: string }[]; value: T; onChange: (id: T) => void; label: string }) {
  const seg = useRef<HTMLDivElement>(null);
  const ind = useRef<HTMLSpanElement>(null);

  useLayoutEffect(() => {
    const place = () => {
      const button = seg.current?.querySelector<HTMLElement>('[aria-pressed="true"]');
      if (!button || !ind.current) return;
      ind.current.style.width = `${button.offsetWidth}px`;
      ind.current.style.transform = `translateX(${button.offsetLeft}px)`;
    };
    place();
    const el = seg.current;
    if (!el) return;
    const observer = new ResizeObserver(place);
    observer.observe(el);
    return () => observer.disconnect();
  }, [value]);

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const index = options.findIndex((o) => o.id === value);
    const next =
      event.key === "ArrowRight" ? index + 1 : event.key === "ArrowLeft" ? index - 1 : event.key === "Home" ? 0 : event.key === "End" ? options.length - 1 : null;
    if (next === null) return;
    event.preventDefault();
    const clamped = Math.max(0, Math.min(options.length - 1, next));
    onChange(options[clamped].id);
    seg.current?.querySelectorAll<HTMLElement>("button")[clamped]?.focus();
  }

  return (
    <div className="seg" ref={seg} role="group" aria-label={label} onKeyDown={onKeyDown}>
      <span className="ind" ref={ind} />
      {options.map((option) => (
        <button key={option.id} type="button" aria-pressed={option.id === value} tabIndex={option.id === value ? 0 : -1} onClick={() => onChange(option.id)}>
          {option.label}
        </button>
      ))}
    </div>
  );
}

interface Inspect {
  k: number;
  t: number;
  hole: boolean;
  fresh: boolean;
}

export function GapChart({ series, bands, sessions, now, openLabel }: GapChartProps) {
  const params = useParams<{ rwaId?: string }>();
  const rwaId = params?.rwaId ?? null;
  const patternId = useId().replace(/:/g, "");
  const [range, setRange] = useState<GapRangeId>(DEFAULT_GAP_RANGE);
  const [remote, setRemote] = useState<Partial<Record<GapRangeId, Remote>>>({});
  const [shownRange, setShownRange] = useState<GapRangeId>(DEFAULT_GAP_RANGE);
  const [hidden, setHidden] = useState<ReadonlySet<string>>(new Set());
  const [focus, setFocus] = useState<string | null>(null);
  const [width, setWidth] = useState(0);
  const [inspect, setInspect] = useState<Inspect | null>(null);
  const keyIndex = useRef(-1);
  const box = useRef<HTMLDivElement>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const tipRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const observer = new ResizeObserver(() => setWidth(el.clientWidth));
    observer.observe(el);
    setWidth(el.clientWidth);
    return () => observer.disconnect();
  }, []);

  const spec = gapRangeSpec(range)!;
  const entry = remote[range];
  const entryAt = entry?.status === "ok" ? entry.at : null;

  const [tick, setTick] = useState(0);
  useEffect(() => {
    const id = setInterval(() => {
      if (document.visibilityState === "visible") setTick((n) => n + 1);
    }, 60_000);
    return () => clearInterval(id);
  }, []);

  useEffect(() => {
    if (!rwaId) return;
    if (entryAt !== null && Date.now() - entryAt < spec.ttlMs) return;
    const controller = new AbortController();
    fetch(`/api/activity/${encodeURIComponent(rwaId)}/gap?range=${range}`, { signal: controller.signal })
      .then((res) => (res.ok ? (res.json() as Promise<GapHistoryWire>) : Promise.reject(new Error(String(res.status)))))
      .then((wire) => {
        setRemote((prev) => ({ ...prev, [range]: { status: "ok", view: toView(wire), at: Date.now() } }));
        setShownRange(range);
      })
      .catch(() => {
        if (!controller.signal.aborted) setRemote((prev) => (prev[range]?.status === "ok" ? prev : { ...prev, [range]: { status: "error" } }));
      });
    return () => controller.abort();
  }, [range, rwaId, entryAt, spec.ttlMs, tick]);

  const propView: View = {
    from: now - 72 * HOUR_MS,
    to: now,
    bucketMs: BUCKET_MS,
    since: null,
    pts: new Map(series.map((s) => [s.mint, s.pts])),
    sessions,
    bands,
  };
  const viewOf = (id: GapRangeId): View | null => {
    const r = remote[id];
    if (r?.status === "ok") return r.view;
    return id === DEFAULT_GAP_RANGE ? propView : null;
  };
  const view = viewOf(range) ?? viewOf(shownRange) ?? propView;
  const viewRange = viewOf(range) ? range : viewOf(shownRange) ? shownRange : DEFAULT_GAP_RANGE;
  const viewSpec = gapRangeSpec(viewRange)!;
  const pending = range !== viewRange && entry?.status !== "error";
  const failed = range !== viewRange && entry?.status === "error";

  const { from, to, bucketMs } = view;
  const holeMs = viewSpec.holeMs;
  const styled = series.map((s, i) => ({ ...s, sty: STYLES[i % STYLES.length], on: !hidden.has(s.mint) }));
  const live = styled.map((s) => ({ ...s, vis: (view.pts.get(s.mint) ?? []).filter((p) => p.t >= from && p.t <= to) })).filter((s) => s.vis.length > 0);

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
  const mid = (k: number) => Math.min(k + bucketMs / 2, to);
  const shown = live.filter((s) => s.on);
  const gaps = noDataSpans(
    shown.flatMap((s) => s.vis.map((p) => p.t)),
    from,
    to,
    holeMs,
  );

  const holeAt = (t: number) => gaps.some((span) => t > span.from && t < span.to);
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
    if (t < from || t > to) return clear();
    show(t, nearestKey(keys, t - bucketMs / 2), holeAt(t));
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

  function pickRange(next: GapRangeId) {
    if (next === range) return;
    clear();
    setRange(next);
  }

  const grid: number[] = [];
  for (let t = Math.ceil(from / bucketMs) * bucketMs; t <= to; t += bucketMs) grid.push(t);
  const xTicks = timeTicks(grid, bucketMs, false, Math.max(2, Math.floor(plotW / 80))).filter((tick) => x(tick.t) > PAD.l + EDGE && x(tick.t) < W - PAD.r - EDGE);

  const windowText = spec.hours < 48 ? `${spec.hours} hours` : `${spec.hours / 24} days`;
  const summary = live.length
    ? `Gap over the last ${windowText}, ${bucketText(bucketMs)}. ${live
        .map((s) => {
          const v = s.vis.map((p) => p.g);
          return `${s.issuerName}: latest ${pct(v[v.length - 1])}, range ${pct(Math.min(...v))} to ${pct(Math.max(...v))}`;
        })
        .join(". ")}. Tinted bands mark ${openLabel} hours, hatched areas have no data.`
    : "";

  const tipTitle = inspect && !inspect.hole ? `${formatEtTick(inspect.k)}–${etClock.format(Math.min(inspect.k + bucketMs, to))} ET` : null;
  const snap = inspect?.fresh ? { transition: "opacity 100ms" } : undefined;
  const plotBottom = H - PAD.b;
  const ordered = [...live].sort((a, b) => (a.sty.w === b.sty.w ? 0 : a.sty.w > b.sty.w ? 1 : -1));
  const gapLabel = (span: TimeSpan) =>
    view.since !== null && span.from === from && view.since > from && span.to - view.since <= Math.max(holeMs, bucketMs) * 2 ? `Recording began ${etDate.format(view.since)}` : "No data";

  return (
    <section className="panel ch gch" aria-labelledby="hist-h">
      <div className="ch-h">
        <h2 id="hist-h">
          Gap history<small>ET</small>
        </h2>
        <Segmented options={GAP_RANGES} value={range} onChange={pickRange} label="Chart window" />
      </div>
      <div className="lg" role="group" aria-label="Show or hide issuers">
        {styled.map((s) => (
          <button
            key={s.mint}
            type="button"
            aria-pressed={s.on}
            onClick={() => toggle(s.mint)}
            onPointerEnter={() => setFocus(s.mint)}
            onPointerLeave={() => setFocus(null)}
            onFocus={() => setFocus(s.mint)}
            onBlur={() => setFocus(null)}
          >
            <IssuerLogo name={s.issuerName} size={18} />
            <svg viewBox="0 0 18 6" aria-hidden="true">
              <path d="M1 3h16" style={{ stroke: s.sty.c, strokeWidth: s.sty.w, strokeDasharray: s.sty.d ? s.sty.d.replace("8 3 2 3", "5 2 1.5 2").replace("5 4", "4 3") : undefined }} />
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
      <div className={`cv${pending ? " busy" : ""}`} ref={box} style={width ? undefined : { minHeight: H }} aria-busy={pending}>
        {failed && <p className="gch-err">{spec.label} history is unavailable right now. Showing {viewSpec.label}.</p>}
        {width > 0 &&
          (live.length === 0 ? (
            <div className="nochart">No gap recorded in this window</div>
          ) : (
            <>
              <svg
                ref={svgRef}
                className={`gc${inspect ? " hov" : ""}${focus ? " foc" : ""}`}
                viewBox={`0 0 ${W} ${H}`}
                height={H}
                tabIndex={0}
                role="img"
                aria-label={`Gap history chart, ${bucketText(bucketMs)}. Use left and right arrow keys to inspect points.`}
                aria-describedby="chSum"
                onPointerMove={onPointerMove}
                onPointerLeave={clear}
                onBlur={clear}
                onKeyDown={onKeyDown}
              >
                <defs>
                  <pattern id={patternId} width={6} height={6} patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
                    <line className="hatch" x1={0} y1={0} x2={0} y2={6} />
                  </pattern>
                </defs>
                <g className="bands">
                  {view.bands
                    .filter((band) => band.to > from && band.from < to)
                    .map((band) => {
                      const a = x(Math.max(band.from, from));
                      const b = x(Math.min(band.to, to));
                      return (
                        <g key={band.from}>
                          <rect x={a.toFixed(1)} y={PAD.t} width={Math.max(2, b - a).toFixed(1)} height={plotBottom - PAD.t} />
                          <line x1={a.toFixed(1)} x2={(a + Math.max(2, b - a)).toFixed(1)} y1={PAD.t} y2={PAD.t} />
                        </g>
                      );
                    })}
                </g>
                <g className="nd">
                  {gaps.map((span) => {
                    const a = x(span.from);
                    const b = x(span.to);
                    if (b - a < 2) return null;
                    const text = gapLabel(span);
                    return (
                      <g key={span.from}>
                        <rect x={a.toFixed(1)} y={PAD.t} width={(b - a).toFixed(1)} height={plotBottom - PAD.t} style={{ fill: `url(#${patternId})` }} />
                        {b - a > text.length * 6.5 + 16 && (
                          <text x={((a + b) / 2).toFixed(1)} y={PAD.t + 16}>
                            {text}
                          </text>
                        )}
                      </g>
                    );
                  })}
                </g>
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
                {xTicks.map((tick) => (
                  <text key={tick.t} x={x(tick.t).toFixed(1)} y={H - 8} textAnchor="middle">
                    {tick.label}
                  </text>
                ))}
                <g key={viewRange}>
                  {ordered.map((s) => {
                    const runs = splitRuns(s.vis, holeMs);
                    const cls = `${s.on ? "" : " off"}${focus === s.mint ? " hi" : ""}`;
                    return (
                      <g key={s.mint}>
                        {runs.slice(1).map((run, i) => {
                          const a = runs[i][runs[i].length - 1];
                          const b = run[0];
                          return <line key={b.k} className={`bridge${cls}`} x1={x(a.t).toFixed(1)} y1={y(a.g).toFixed(1)} x2={x(b.t).toFixed(1)} y2={y(b.g).toFixed(1)} style={{ stroke: s.sty.c }} />;
                        })}
                        <path
                          className={`ln ${s.sty.d ? "fade" : "anim"}${cls}`}
                          d={runs
                            .filter((run) => run.length > 1)
                            .map((run) => smooth(run.map((p) => [x(p.t), y(p.g)] as Point)))
                            .join("")}
                          pathLength={s.sty.d ? undefined : 1}
                          style={{ stroke: s.sty.c, strokeWidth: s.sty.w, strokeDasharray: s.sty.d || undefined }}
                        />
                        {runs
                          .filter((run) => run.length === 1)
                          .map(([p]) => (
                            <circle key={p.k} className={`pt${cls}`} cx={x(p.t).toFixed(1)} cy={y(p.g).toFixed(1)} r={s.sty.w + 0.5} style={{ fill: s.sty.c }} />
                          ))}
                      </g>
                    );
                  })}
                </g>
                <line className="cx" x1={0} x2={0} y1={PAD.t} y2={plotBottom} style={{ transform: `translateX(${xs.toFixed(1)}px)`, ...snap }} />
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
                  <i>{inspect && !inspect.hole ? sessionName(view.sessions[inspect.k], openLabel) : ""}</i>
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
            <i className="ob" />
            {openLabel}
          </span>
          <span className="leg">
            <i className="nd" />
            No data
          </span>
        </span>
        <span>{bucketText(bucketMs)} · our snapshots</span>
      </div>
    </section>
  );
}
