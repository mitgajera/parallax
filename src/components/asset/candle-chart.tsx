"use client";

import { type PointerEvent, useEffect, useRef, useState } from "react";
import { compactUsd, isUp, pct, usd } from "@/components/app/fmt";
import type { IntervalSpec } from "@/lib/market-activity/intervals";
import type { Candle, PriceUnit, ReferencePoint } from "@/lib/market-activity/types";
import { candleTitle, priceDomain, priceTicks, referenceAt, referenceRuns, timeTicks } from "./activity-logic";

const PAD = { l: 4, r: 58, t: 8, b: 24 };

export type PriceChartKind = "candles" | "line" | "area";
export const PRICE_CHART_KINDS: { id: PriceChartKind; label: string }[] = [
  { id: "candles", label: "Candles" },
  { id: "line", label: "Line" },
  { id: "area", label: "Area" },
];
const EDGE = 26;

interface CandleChartProps {
  candles: Candle[];
  reference: ReferencePoint[];
  unit: PriceUnit;
  label: string;
  spec: IntervalSpec;
  kind?: PriceChartKind;
}

export function CandleChart({ candles, reference, unit, label, spec, kind = "candles" }: CandleChartProps) {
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

  const step = spec.stepMs;
  const W = Math.max(280, width);
  const H = W < 520 ? 200 : 250;
  const [lo, hi] = domain;
  const from = candles[0].t;
  const to = candles[candles.length - 1].t + step;
  const plotW = W - PAD.l - PAD.r;
  const x = (t: number) => PAD.l + ((t - from) / (to - from)) * plotW;
  const y = (v: number) => PAD.t + (H - PAD.t - PAD.b) * (1 - (v - lo) / (hi - lo));
  const slot = plotW / Math.max(1, (to - from) / step);
  const body = Math.max(1, Math.min(10, slot * 0.6));
  const ticks = priceTicks(lo, hi);
  const xTicks = timeTicks(
    candles.map((c) => c.t),
    step,
    spec.daily,
    Math.max(2, Math.floor(plotW / 80)),
  ).filter((tick) => x(tick.t) + slot / 2 > PAD.l + EDGE && x(tick.t) + slot / 2 < W - PAD.r - EDGE);
  const runs = referenceRuns(reference, step);
  const active = hover === null ? null : candles[hover];
  const activeRef = active ? referenceAt(reference, active.t) : null;

  const onMove = (event: PointerEvent<SVGSVGElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    const t = from + ((((event.clientX - rect.left) / rect.width) * W - PAD.l) / plotW) * (to - from);
    const index = candles.findLastIndex((c) => c.t <= t);
    setHover(index >= 0 && t < candles[index].t + step ? index : null);
  };

  const closeRuns: Candle[][] = [];
  candles.forEach((c, i) => {
    if (i === 0 || c.t - candles[i - 1].t > step * 1.5) closeRuns.push([c]);
    else closeRuns[closeRuns.length - 1].push(c);
  });
  const cxOf = (c: Candle) => x(c.t) + slot / 2;
  const linePts = (run: Candle[]) => run.map((c) => `${cxOf(c).toFixed(1)},${y(c.c).toFixed(1)}`).join(" ");
  const base = H - PAD.b;

  const tipLeft = active ? Math.min(Math.max(0, x(active.t) + slot / 2 + 12), Math.max(0, W - 220)) : 0;

  return (
    <div className="cv" ref={box}>
      <svg
        className="cc"
        viewBox={`0 0 ${W} ${H}`}
        height={H}
        role="img"
        aria-label={`${spec.id} ${label} ${kind === "candles" ? "candles" : `${kind} chart of closes`}, ${unit === "share" ? "per share" : "token price"}, ${candles.length} candles${reference.length ? ", with the real share reference" : ""}`}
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
          {xTicks.map((tick) => (
            <text key={tick.t} x={x(tick.t) + slot / 2} y={H - 6} textAnchor="middle">
              {tick.label}
            </text>
          ))}
        </g>
        {kind === "candles" ? (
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
        ) : (
          <g className={`pl-${kind}`}>
            {closeRuns.map((run) =>
              run.length === 1 ? (
                <circle key={run[0].t} className="pdot" cx={cxOf(run[0])} cy={y(run[0].c)} r={2} />
              ) : (
                <g key={run[0].t}>
                  {kind === "area" && (
                    <polygon className="parea" points={`${cxOf(run[0]).toFixed(1)},${base} ${linePts(run)} ${cxOf(run[run.length - 1]).toFixed(1)},${base}`} />
                  )}
                  <polyline className="pline" points={linePts(run)} />
                </g>
              ),
            )}
            {active && <circle className="pdot on" cx={cxOf(active)} cy={y(active.c)} r={3.5} />}
          </g>
        )}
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
            {candleTitle(active.t, spec.daily)}
            <i>{spec.id}</i>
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
