"use client";

import { type CSSProperties, type PointerEvent, useId, useState } from "react";
import { formatUsd } from "@/lib/format";

export interface ChartPoint {
  t: number;
  token: number;
  real: number;
  open: boolean;
}

const CW = 480;
const CH = 168;
const PAD = 16;
const TAG_GAP_PX = 22;
const GAP_MS = 90 * 60 * 1000;

const ET = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", weekday: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
const ET_DAY = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", weekday: "short" });

function etLabel(t: number): string {
  const parts = Object.fromEntries(ET.formatToParts(t).map((part) => [part.type, part.value]));
  return `${parts.weekday} ${parts.hour}:${parts.minute} ET`;
}

const fx = (value: number) => value.toFixed(1);

function geometry(points: ChartPoint[]) {
  const t0 = points[0].t;
  const span = points[points.length - 1].t - t0 || 1;
  const values = points.flatMap((point) => [point.token, point.real]);
  const lo = Math.min(...values);
  const hi = Math.max(...values);
  const range = hi - lo || 1;
  const x = (t: number) => ((t - t0) / span) * CW;
  const y = (v: number) => PAD + (1 - (v - lo) / range) * (CH - PAD * 2);

  let line = `M${fx(x(points[0].t))},${fx(y(points[0].token))}`;
  for (let i = 1; i < points.length; i++) {
    const x0 = x(points[i - 1].t);
    const x1 = x(points[i].t);
    const y0 = y(points[i - 1].token);
    const y1 = y(points[i].token);
    const mid = (x0 + x1) / 2;
    // Across a hole in the snapshots, draw a straight segment instead of inventing a smooth shape.
    const [c0, c1] = points[i].t - points[i - 1].t > GAP_MS ? [y0 + (y1 - y0) / 2, y0 + (y1 - y0) / 2] : [y0, y1];
    line += ` C${fx(mid)},${fx(c0)} ${fx(mid)},${fx(c1)} ${fx(x1)},${fx(y1)}`;
  }
  const area = `${line} L${CW},${CH} L0,${CH} Z`;
  const ref = points.map((point, i) => `${i ? "L" : "M"}${fx(x(point.t))},${fx(y(point.real))}`).join(" ");

  const sessions: [number, number][] = [];
  let start: number | null = null;
  for (const point of points) {
    if (point.open && start === null) start = point.t;
    else if (!point.open && start !== null) {
      sessions.push([start, point.t]);
      start = null;
    }
  }
  if (start !== null) sessions.push([start, points[points.length - 1].t]);

  return { x, y, line, area, ref, sessions };
}

export function HeroChart({ points }: { points: ChartPoint[] }) {
  const gradientId = useId();
  const [hover, setHover] = useState<number | null>(null);
  const { x, y, line, area, ref, sessions } = geometry(points);

  const first = points[0];
  const last = points[points.length - 1];
  const color = last.token >= first.token ? "var(--up-l)" : "var(--down-l)";
  const endY = (y(last.token) / CH) * 100;
  const realY = (y(last.real) / CH) * 100;
  const apart = (Math.abs(endY - realY) * CH) / 100;
  const nudge = apart < TAG_GAP_PX ? ((TAG_GAP_PX - apart) / 2 / CH) * 100 : 0;
  const tokenTagY = endY + (endY >= realY ? nudge : -nudge);
  const realTagY = realY + (endY >= realY ? -nudge : nudge);

  function onMove(event: PointerEvent<HTMLDivElement>) {
    const box = event.currentTarget.getBoundingClientRect();
    const fraction = Math.min(1, Math.max(0, (event.clientX - box.left) / box.width));
    const target = first.t + fraction * (last.t - first.t);
    let best = 0;
    for (let i = 1; i < points.length; i++) {
      if (Math.abs(points[i].t - target) < Math.abs(points[best].t - target)) best = i;
    }
    setHover(best);
  }

  const point = hover === null ? null : points[hover];
  const hoverX = point ? (x(point.t) / CW) * 100 : 0;
  const hoverY = point ? (y(point.token) / CH) * 100 : 0;

  return (
    <div className="chart" style={{ "--c": color } as CSSProperties} onPointerMove={onMove} onPointerLeave={() => setHover(null)}>
      <svg viewBox={`0 0 ${CW} ${CH}`} preserveAspectRatio="none" aria-hidden>
        <defs>
          <linearGradient id={gradientId} x1="0" x2="0" y1="0" y2="1">
            <stop offset="0" stopOpacity=".08" style={{ stopColor: color }} />
            <stop offset="1" stopOpacity=".08" style={{ stopColor: color }} />
          </linearGradient>
        </defs>
        {[0.25, 0.5, 0.75].map((f) => (
          <line key={f} className="grid" x1="0" x2={CW} y1={CH * f} y2={CH * f} />
        ))}
        {sessions.map(([a, b], i) => (
          <rect key={i} className="sess" x={x(a)} y="0" width={Math.max(0, x(b) - x(a))} height={CH} rx="4" />
        ))}
        <path className="ar" fill={`url(#${gradientId})`} style={{ d: `path("${area}")` } as CSSProperties} />
        <path className="ref" style={{ d: `path("${ref}")` } as CSSProperties} />
        <path className="ln draw" pathLength={1} style={{ d: `path("${line}")`, stroke: color } as CSSProperties} />
      </svg>
      {sessions.map(([a], i) => (
        <span key={i} className="lbl" style={{ left: `${(x(a) / CW) * 100}%` }}>
          {ET_DAY.format(a)}
        </span>
      ))}
      <span className="end" style={{ left: "100%", top: `${endY}%` }} />
      <span className="tag tok" style={{ top: `${tokenTagY}%` }}>
        {formatUsd(last.token)}
      </span>
      <span className="tag real" style={{ top: `${realTagY}%` }}>
        {formatUsd(last.real)}
      </span>
      <span className="xh" style={{ left: `${hoverX}%` }} />
      <span className="xd" style={{ left: `${hoverX}%`, top: `${hoverY}%` }} />
      <span className="xt" style={{ left: `${Math.min(80, Math.max(20, hoverX))}%` }}>
        {point ? `${etLabel(point.t)} · ${formatUsd(point.token)}${point.open ? " · NYSE open" : ""}` : ""}
      </span>
    </div>
  );
}
