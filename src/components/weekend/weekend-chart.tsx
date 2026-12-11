"use client";

import { CartesianGrid, ReferenceLine, ResponsiveContainer, Scatter, ScatterChart, Tooltip, XAxis, YAxis } from "recharts";
import { formatPct } from "@/lib/format";
import { symmetricAxis } from "./weekend-format";

export interface ChartPoint {
  ticker: string;
  implied: number;
  actual: number;
  error: number;
  hit: boolean;
}

const AXIS_TICK = { fill: "var(--muted-foreground)", fontSize: 11, fontFamily: "var(--font-inter)", fontVariantNumeric: "tabular-nums" };

function PointTooltip({ active, payload }: { active?: boolean; payload?: { payload: ChartPoint }[] }) {
  const point = active ? payload?.[0]?.payload : undefined;
  if (!point) return null;
  return (
    <div className="num rounded-md border bg-popover px-3 py-2 text-xs text-popover-foreground shadow-sm">
      <p className="font-medium">{point.ticker}</p>
      <p className="text-muted-foreground">Implied {formatPct(point.implied)}</p>
      <p className="text-muted-foreground">Actual {formatPct(point.actual)}</p>
      <p className="text-muted-foreground">
        Error {point.error >= 0 ? "+" : "−"}
        {Math.abs(point.error).toFixed(2)} pts · {point.hit ? "direction right" : "direction wrong"}
      </p>
    </div>
  );
}

function HitDot({ cx, cy }: { cx?: number; cy?: number }) {
  if (cx === undefined || cy === undefined) return null;
  return <circle cx={cx} cy={cy} r={4.5} fill="var(--premium)" stroke="var(--card)" strokeWidth={2} />;
}

function MissDot({ cx, cy }: { cx?: number; cy?: number }) {
  if (cx === undefined || cy === undefined) return null;
  const s = 4;
  return (
    <g stroke="var(--discount)" strokeWidth={2} strokeLinecap="round">
      <line x1={cx - s} y1={cy - s} x2={cx + s} y2={cy + s} />
      <line x1={cx - s} y1={cy + s} x2={cx + s} y2={cy - s} />
    </g>
  );
}

export function WeekendChart({ points }: { points: ChartPoint[] }) {
  const { domain, ticks } = symmetricAxis(points.flatMap((point) => [point.implied, point.actual]));
  const [min, max] = domain;
  const hits = points.filter((point) => point.hit);
  const misses = points.filter((point) => !point.hit);

  return (
    <figure className="flex flex-col gap-3">
      <div aria-hidden className="mx-auto aspect-square w-full max-w-xl">
        <ResponsiveContainer width="100%" height="100%">
          <ScatterChart margin={{ top: 8, right: 16, bottom: 20, left: 4 }}>
            <CartesianGrid stroke="var(--border)" strokeOpacity={0.6} />
            <XAxis
              type="number"
              dataKey="implied"
              domain={domain}
              ticks={ticks}
              tickFormatter={(value: number) => formatPct(value, 1)}
              tick={AXIS_TICK}
              stroke="var(--border)"
              label={{ value: "Implied by weekend token move", position: "insideBottom", offset: -14, fill: "var(--muted-foreground)", fontSize: 12 }}
            />
            <YAxis
              type="number"
              dataKey="actual"
              domain={domain}
              ticks={ticks}
              tickFormatter={(value: number) => formatPct(value, 1)}
              tick={AXIS_TICK}
              stroke="var(--border)"
              width={64}
            />
            <ReferenceLine x={0} stroke="var(--muted-foreground)" strokeOpacity={0.6} />
            <ReferenceLine y={0} stroke="var(--muted-foreground)" strokeOpacity={0.6} />
            <ReferenceLine
              segment={[
                { x: min, y: min },
                { x: max, y: max },
              ]}
              stroke="var(--primary)"
              strokeDasharray="4 4"
              strokeWidth={1.5}
            />
            <Tooltip content={<PointTooltip />} cursor={false} isAnimationActive={false} />
            <Scatter data={hits} shape={<HitDot />} isAnimationActive={false} />
            <Scatter data={misses} shape={<MissDot />} isAnimationActive={false} />
          </ScatterChart>
        </ResponsiveContainer>
      </div>
      <figcaption className="flex flex-wrap gap-x-5 gap-y-2 text-xs text-muted-foreground">
        <span className="inline-flex items-center gap-2">
          <svg aria-hidden width={12} height={12} viewBox="0 0 12 12">
            <circle cx={6} cy={6} r={4.5} fill="var(--premium)" />
          </svg>
          Direction right
        </span>
        <span className="inline-flex items-center gap-2">
          <svg aria-hidden width={12} height={12} viewBox="0 0 12 12">
            <g stroke="var(--discount)" strokeWidth={2} strokeLinecap="round">
              <line x1={2} y1={2} x2={10} y2={10} />
              <line x1={2} y1={10} x2={10} y2={2} />
            </g>
          </svg>
          Direction wrong
        </span>
        <span className="inline-flex items-center gap-2">
          <svg aria-hidden width={24} height={8} viewBox="0 0 24 8">
            <line x1={0} x2={24} y1={4} y2={4} stroke="var(--primary)" strokeWidth={1.5} strokeDasharray="4 4" />
          </svg>
          Perfect forecast
        </span>
        <span>Vertical axis: actual Monday open vs Friday close.</span>
      </figcaption>
    </figure>
  );
}
