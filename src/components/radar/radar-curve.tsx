"use client";

import { useId, useState } from "react";
import { formatCompactUsd } from "@/lib/format";
import type { CurvePoint } from "@/lib/radar/model";

const W = 640;
const H = 260;
const PAD = { top: 16, right: 16, bottom: 28, left: 56 };
const DEFAULT_DROP = 10;

function niceMax(value: number): number {
  if (value <= 0) return 1;
  const magnitude = 10 ** Math.floor(Math.log10(value));
  const step = [1, 2, 2.5, 5, 10].find((candidate) => candidate * magnitude >= value) ?? 10;
  return step * magnitude;
}

export function RadarCurve({ curve, totalDebtUsd }: { curve: CurvePoint[]; totalDebtUsd: number }) {
  const maxDrop = curve.length - 1;
  const [drop, setDrop] = useState(Math.min(DEFAULT_DROP, maxDrop));
  const sliderId = useId();
  const yMax = niceMax(curve[maxDrop]?.debtUsd ?? 0);
  const x = (d: number) => PAD.left + (d / maxDrop) * (W - PAD.left - PAD.right);
  const y = (v: number) => H - PAD.bottom - (v / yMax) * (H - PAD.top - PAD.bottom);

  let line = `M ${x(0)} ${y(curve[0].debtUsd)}`;
  for (let i = 1; i < curve.length; i++) line += ` H ${x(i)} V ${y(curve[i].debtUsd)}`;
  const area = `${line} V ${y(0)} H ${x(0)} Z`;
  let selected = `M ${x(0)} ${y(curve[0].debtUsd)}`;
  for (let i = 1; i <= drop; i++) selected += ` H ${x(i)} V ${y(curve[i].debtUsd)}`;
  const selectedArea = `${selected} V ${y(0)} H ${x(0)} Z`;

  const point = curve[drop];
  const share = totalDebtUsd > 0 ? (point.debtUsd / totalDebtUsd) * 100 : 0;
  const yTicks = [0, 0.25, 0.5, 0.75, 1].map((f) => f * yMax);

  function pick(clientX: number, rect: DOMRect) {
    const local = ((clientX - rect.left) / rect.width) * W;
    const d = Math.round(((local - PAD.left) / (W - PAD.left - PAD.right)) * maxDrop);
    setDrop(Math.max(0, Math.min(maxDrop, d)));
  }

  return (
    <div className="panel grid overflow-hidden lg:grid-cols-[300px_minmax(0,1fr)]">
      <div className="flex flex-col justify-between gap-6 border-b p-6 sm:p-8 lg:border-r lg:border-b-0">
        <div className="flex flex-col gap-2">
          <label htmlFor={sliderId} className="text-sm text-muted-foreground">
            If Wall Street opens
          </label>
          <p className="num text-5xl font-medium tracking-[-0.04em] text-premium">−{drop}%</p>
          <input
            id={sliderId}
            type="range"
            min={0}
            max={maxDrop}
            step={1}
            value={drop}
            onChange={(event) => setDrop(Number(event.target.value))}
            aria-valuetext={`${drop}% lower open`}
            className="mt-2 w-full accent-[var(--premium)]"
          />
        </div>
        <dl className="flex flex-col gap-4">
          <div className="flex flex-col gap-0.5">
            <dt className="text-xs text-muted-foreground">Debt in loans past the line</dt>
            <dd className="num text-2xl font-medium tabular-nums">{formatCompactUsd(point.debtUsd)}</dd>
            <dd className="text-xs text-muted-foreground">{share.toFixed(1)}% of all debt backed by stocks</dd>
          </div>
          <div className="grid grid-cols-2 gap-4">
            <div className="flex flex-col gap-0.5">
              <dt className="text-xs text-muted-foreground">Loans</dt>
              <dd className="num text-lg font-medium">{point.loans.toLocaleString("en-US")}</dd>
            </div>
            <div className="flex flex-col gap-0.5">
              <dt className="text-xs text-muted-foreground">Stock collateral</dt>
              <dd className="num text-lg font-medium">{formatCompactUsd(point.stockCollateralUsd)}</dd>
            </div>
          </div>
        </dl>
      </div>
      <figure className="flex min-w-0 flex-col gap-3 bg-raised p-6 sm:p-8">
        <figcaption className="flex flex-col gap-0.5">
          <span className="text-sm font-medium">Debt that crosses the liquidation line, by size of the opening drop</span>
          <span className="text-xs text-muted-foreground">Every tokenized stock moves by the same amount. Hover or drag to pick a drop.</span>
        </figcaption>
        <svg
          viewBox={`0 0 ${W} ${H}`}
          className="h-auto w-full touch-none select-none"
          role="img"
          aria-label={`At a ${drop}% lower open, ${formatCompactUsd(point.debtUsd)} of debt in ${point.loans} loans crosses the liquidation line`}
          onPointerMove={(event) => pick(event.clientX, event.currentTarget.getBoundingClientRect())}
          onPointerDown={(event) => pick(event.clientX, event.currentTarget.getBoundingClientRect())}
        >
          {yTicks.map((tick) => (
            <g key={tick}>
              <line x1={PAD.left} x2={W - PAD.right} y1={y(tick)} y2={y(tick)} stroke="var(--border)" strokeWidth={1} />
              <text x={PAD.left - 8} y={y(tick)} dy="0.32em" textAnchor="end" className="fill-muted-foreground font-mono text-[10px]">
                {formatCompactUsd(tick)}
              </text>
            </g>
          ))}
          {[0, 10, 20, 30, 40].filter((d) => d <= maxDrop).map((d) => (
            <text key={d} x={x(d)} y={H - 8} textAnchor="middle" className="fill-muted-foreground font-mono text-[10px]">
              {d === 0 ? "0%" : `−${d}%`}
            </text>
          ))}
          <path d={area} fill="var(--foreground)" fillOpacity={0.06} />
          <path d={selectedArea} fill="var(--premium)" fillOpacity={0.18} />
          <path d={line} fill="none" stroke="var(--foreground)" strokeWidth={2} strokeLinejoin="round" />
          <path d={selected} fill="none" stroke="var(--premium)" strokeWidth={2} strokeLinejoin="round" />
          <line x1={x(drop)} x2={x(drop)} y1={PAD.top} y2={y(0)} stroke="var(--premium)" strokeWidth={1.5} strokeDasharray="3 3" />
          <circle cx={x(drop)} cy={y(point.debtUsd)} r={5} fill="var(--premium)" stroke="var(--card)" strokeWidth={2} />
        </svg>
      </figure>
    </div>
  );
}
