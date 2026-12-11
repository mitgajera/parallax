"use client";

import { type PointerEvent, useEffect, useRef, useState } from "react";
import { compactUsd, etTime, isUp, pct, usd } from "@/components/app/fmt";
import type { Candle, PriceUnit, ReferencePoint } from "@/lib/market-activity/types";
import { priceDomain, priceTicks, referenceAt, referenceRuns } from "./activity-logic";

const PAD = { l: 4, r: 58, t: 8, b: 24 };
const HOUR_MS = 3_600_000;
const dayHour = { weekday: "short", hour: "2-digit", minute: "2-digit" } as const;

export function CandleChart({ candles, reference, unit, label }: { candles: Candle[]; reference: ReferencePoint[]; unit: PriceUnit; label: string }) {
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const [hover, setHover] = useState<number | null>(null);

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const observer = new ResizeObserver(() => setWidth(el.clientWidth));
    observer.observe(el);
    setWidth(el.clientWidth);
    return () => observer.disconnect();
  }, []);

  const domain = priceDomain(candles, reference);
  if (!domain || candles.length === 0) return <p className="nochart">No candles in this window.</p>;

  const W = Math.max(280, width);
  const H = W < 520 ? 200 : 250;
  const [lo, hi] = domain;
  const from = candles[0].t;
  const to = candles[candles.length - 1].t + HOUR_MS;
  const plotW = W - PAD.l - PAD.r;
  const x = (t: number) => PAD.l + ((t - from) / (to - from)) * plotW;
  const y = (v: number) => PAD.t + (H - PAD.t - PAD.b) * (1 - (v - lo) / (hi - lo));
  const slot = plotW / Math.max(1, (to - from) / HOUR_MS);
  const body = Math.max(1, Math.min(10, slot * 0.6));
  const ticks = priceTicks(lo, hi);
  const tickEvery = W < 520 ? 24 : 12;
  const timeTicks = candles
    .filter((c) => new Date(c.t).getUTCHours() % tickEvery === 5)
    .map((c) => c.t)
    .filter((t) => x(t) > PAD.l + 32 && x(t) < W - PAD.r - 32);
  const runs = referenceRuns(reference);
  const active = hover === null ? null : candles[hover];
  const activeRef = active ? referenceAt(reference, active.t) : null;

  const onMove = (event: PointerEvent<SVGSVGElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    const t = from + ((event.clientX - rect.left - PAD.l) / plotW) * (to - from);
    const index = Math.min(candles.length - 1, Math.max(0, candles.findLastIndex((c) => c.t <= t)));
    setHover(index);
  };

  const tipLeft = active ? Math.min(Math.max(0, x(active.t) + slot / 2 + 12), Math.max(0, W - 220)) : 0;

  return (
    <div className="cv" ref={box}>
      <svg
        className="cc"
        viewBox={`0 0 ${W} ${H}`}
        height={H}
        role="img"
        aria-label={`Hourly ${label} candles, ${unit === "share" ? "per share" : "token price"}, last ${candles.length} hours${reference.length ? ", with the real share reference" : ""}`}
        onPointerMove={onMove}
        onPointerLeave={() => setHover(null)}
      >
        <g className="grid">
          {ticks.map((v) => (
            <g key={v}>
              <line x1={PAD.l} x2={W - PAD.r} y1={y(v)} y2={y(v)} />
              <text x={W - PAD.r + 6} y={y(v) + 4}>
                {usd(v)}
              </text>
            </g>
          ))}
          {timeTicks.map((t) => (
            <text key={t} x={x(t)} y={H - 6} textAnchor="middle">
              {etTime(t, { weekday: "short" })}
            </text>
          ))}
        </g>
        <g>
          {candles.map((c, i) => {
            const up = c.c >= c.o;
            const cx = x(c.t) + slot / 2;
            const top = y(Math.max(c.o, c.c));
            return (
              <g key={c.t} className={`${up ? "cu" : "cd"}${hover === i ? " on" : ""}`}>
                <line x1={cx} x2={cx} y1={y(c.h)} y2={y(c.l)} />
                <rect x={cx - body / 2} y={top} width={body} height={Math.max(1, y(Math.min(c.o, c.c)) - top)} rx={1} />
              </g>
            );
          })}
        </g>
        {runs.map((run, i) => (
          <polyline
            key={i}
            className={run.open ? "rf" : "rf closed"}
            points={run.points.map((p) => `${(x(p.t) + slot / 2).toFixed(1)},${y(p.price).toFixed(1)}`).join(" ")}
          />
        ))}
        {active && <line className="cx" x1={x(active.t) + slot / 2} x2={x(active.t) + slot / 2} y1={PAD.t} y2={H - PAD.b} />}
      </svg>
      {active && (
        <div className="ctip on" style={{ transform: `translateX(${tipLeft}px)` }} aria-hidden>
          <small>
            {etTime(active.t, dayHour)} ET<i>1h</i>
          </small>
          <dl className="cq">
            <dt>Open</dt>
            <dd>{usd(active.o)}</dd>
            <dt>High</dt>
            <dd>{usd(active.h)}</dd>
            <dt>Low</dt>
            <dd>{usd(active.l)}</dd>
            <dt>Close</dt>
            <dd className={isUp(active.c / active.o - 1) ? "up" : "down"}>
              {usd(active.c)} {isUp(active.c / active.o - 1) ? "▲" : "▼"} {pct((active.c / active.o - 1) * 100)}
            </dd>
            <dt>Volume</dt>
            <dd>{compactUsd(active.v)}</dd>
            {activeRef && (
              <>
                <dt>{activeRef.open ? "Real share" : "Real share, closed"}</dt>
                <dd>{usd(activeRef.price)}</dd>
              </>
            )}
          </dl>
        </div>
      )}
    </div>
  );
}
