"use client";

import { RollingNumber } from "@/components/rolling-number";
import { useId, useState } from "react";
import { formatCompactUsd } from "@/lib/format";
import type { CurvePoint } from "@/lib/radar/model";

const WIDTH = 400;
const HEIGHT = 120;

export function RadarSlider({ curve }: { curve: CurvePoint[] }) {
  const [drop, setDrop] = useState(10);
  const inputId = useId();
  const max = curve[curve.length - 1]?.dropPct ?? 40;
  const point = curve.find((entry) => entry.dropPct === drop) ?? curve[0];
  const peak = Math.max(1, ...curve.map((entry) => entry.debtUsd));
  const x = (pct: number) => (pct / max) * WIDTH;
  const y = (usd: number) => HEIGHT - (usd / peak) * (HEIGHT - 8);
  const line = curve.map((entry, index) => `${index === 0 ? "M" : "L"}${x(entry.dropPct).toFixed(1)},${y(entry.debtUsd).toFixed(1)}`).join("");
  const upto = curve.filter((entry) => entry.dropPct <= drop);
  const area = upto.length > 1 ? `${upto.map((entry, index) => `${index === 0 ? "M" : "L"}${x(entry.dropPct).toFixed(1)},${y(entry.debtUsd).toFixed(1)}`).join("")}L${x(drop)},${HEIGHT}L0,${HEIGHT}Z` : "";

  return (
    <div className="flex flex-col gap-5">
      <dl className="num grid grid-cols-3 gap-3">
        <div className="flex flex-col gap-1">
          <dt className="text-xs text-muted-foreground">Loans liquidated</dt>
          <dd className="text-2xl font-medium tracking-tight sm:text-3xl"><RollingNumber value={point.loans.toLocaleString("en-US")} /></dd>
        </div>
        <div className="flex flex-col gap-1">
          <dt className="text-xs text-muted-foreground">Debt at risk</dt>
          <dd className="text-2xl font-medium tracking-tight text-premium sm:text-3xl"><RollingNumber value={formatCompactUsd(point.debtUsd)} /></dd>
        </div>
        <div className="flex flex-col gap-1">
          <dt className="text-xs text-muted-foreground">Stock collateral</dt>
          <dd className="text-2xl font-medium tracking-tight sm:text-3xl"><RollingNumber value={formatCompactUsd(point.stockCollateralUsd)} /></dd>
        </div>
      </dl>
      <svg viewBox={`0 0 ${WIDTH} ${HEIGHT}`} className="h-28 w-full overflow-visible" aria-hidden preserveAspectRatio="none">
        <path d={area} fill="color-mix(in oklab, var(--premium) 14%, transparent)" />
        <path d={line} fill="none" stroke="var(--foreground)" strokeWidth={1.75} vectorEffect="non-scaling-stroke" />
        <line x1={x(drop)} x2={x(drop)} y1={0} y2={HEIGHT} stroke="var(--premium)" strokeWidth={1.5} vectorEffect="non-scaling-stroke" />
      </svg>
      <div className="flex flex-col gap-2">
        <label htmlFor={inputId} className="flex items-baseline justify-between text-sm">
          <span className="font-medium">Market opens down</span>
          <span className="num text-lg font-semibold text-premium">−{drop}%</span>
        </label>
        <input
          id={inputId}
          type="range"
          min={0}
          max={max}
          step={1}
          value={drop}
          onChange={(event) => setDrop(Number(event.target.value))}
          aria-valuetext={`Market opens down ${drop} percent: ${point.loans} loans, ${formatCompactUsd(point.debtUsd)} debt liquidated`}
          className="h-10 w-full cursor-pointer accent-[var(--premium)]"
        />
        <p className="flex justify-between text-[11px] text-muted-foreground">
          <span>0%</span>
          <span>Every tokenized stock moves by the same amount</span>
          <span>−{max}%</span>
        </p>
      </div>
    </div>
  );
}
