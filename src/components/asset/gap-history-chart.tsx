"use client";

import { useId, useState } from "react";
import { cn } from "@/lib/utils";
import { CartesianGrid, Line, LineChart, ReferenceArea, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { formatPct } from "@/lib/format";
import { formatEtStamp, formatEtTick, seriesStyle, type HistoryRow, type ShadeRange } from "./history-logic";

export interface ChartSeries {
  mint: string;
  issuerName: string;
}

interface GapHistoryChartProps {
  rows: HistoryRow[];
  series: ChartSeries[];
  ranges: ShadeRange[];
  from: number;
  to: number;
  ticks: number[];
}

const AXIS_TICK = { fill: "var(--muted-foreground)", fontSize: 11, fontFamily: "var(--font-inter)", fontVariantNumeric: "tabular-nums" };
const FRAMES = [
  { label: "6H", hours: 6 },
  { label: "24H", hours: 24 },
  { label: "3D", hours: 72 },
] as const;
const HOUR = 3_600_000;
const MIN_FRAME_POINTS = 8;

function includeZero(bound: "min" | "max") {
  return (value: number) => (bound === "min" ? Math.min(value, 0) : Math.max(value, 0));
}

export function GapHistoryChart({ rows, series, ranges, from, to, ticks }: GapHistoryChartProps) {
  const hatchId = `history-hatch-${useId().replace(/[^a-zA-Z0-9_-]/g, "")}`;
  const nameByMint = new Map(series.map((item) => [item.mint, item.issuerName]));
  const available = FRAMES.filter(
    (frame, index) => index === FRAMES.length - 1 || (to - from > frame.hours * HOUR && rows.filter((row) => row.t >= to - frame.hours * HOUR).length >= MIN_FRAME_POINTS),
  );
  const [frameHours, setFrameHours] = useState<number>(FRAMES[FRAMES.length - 1].hours);
  const full = frameHours === FRAMES[FRAMES.length - 1].hours;
  const start = full ? from : Math.max(from, to - frameHours * HOUR);
  const visibleRows = full ? rows : rows.filter((row) => row.t >= start);
  const visibleRanges = full ? ranges : ranges.filter((range) => range.to > start).map((range) => ({ ...range, from: Math.max(range.from, start) }));

  return (
    <div className="flex flex-col gap-3">
      {available.length > 1 && (
        <div role="radiogroup" aria-label="Timeframe" className="flex w-fit gap-0.5 self-end rounded-full bg-muted p-0.5">
          {available.map((frame) => (
            <button
              key={frame.label}
              type="button"
              role="radio"
              aria-checked={frameHours === frame.hours}
              onClick={() => setFrameHours(frame.hours)}
              className={cn(
                "num h-7 rounded-full px-3 text-xs font-medium transition-[background-color,color,box-shadow] duration-150 active:scale-[0.97] focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
                frameHours === frame.hours
                  ? "bg-card text-foreground shadow-[0_0_0_1px_rgb(0_0_0/0.06),0_1px_2px_rgb(0_0_0/0.08)]"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              {frame.label}
            </button>
          ))}
        </div>
      )}
      <svg aria-hidden width={0} height={0} className="absolute">
        <defs>
          <pattern id={hatchId} width={7} height={7} patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
            <rect width={7} height={7} fill="var(--muted)" fillOpacity={0.5} />
            <line x1={0} y1={0} x2={0} y2={7} stroke="var(--drift)" strokeOpacity={0.35} strokeWidth={1.5} />
          </pattern>
        </defs>
      </svg>
      <div aria-hidden className="h-64 w-full sm:h-72">
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={visibleRows} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
            <CartesianGrid stroke="var(--border)" strokeOpacity={0.5} strokeDasharray="2 4" vertical={false} />
            {visibleRanges.map((range) => (
              <ReferenceArea
                key={range.from}
                x1={range.from}
                x2={range.to}
                fill={`url(#${hatchId})`}
                fillOpacity={1}
                stroke="none"
                ifOverflow="hidden"
              />
            ))}
            <XAxis
              dataKey="t"
              type="number"
              scale="time"
              domain={[start, to]}
              ticks={full ? ticks : undefined}
              tickCount={6}
              tickFormatter={formatEtTick}
              tick={AXIS_TICK}
              stroke="var(--border)"
              interval="preserveStartEnd"
              minTickGap={24}
            />
            <YAxis
              tickFormatter={(value: number) => formatPct(value, 1)}
              tick={AXIS_TICK}
              stroke="var(--border)"
              width={64}
              domain={[includeZero("min"), includeZero("max")]}
            />
            <ReferenceLine y={0} stroke="var(--muted-foreground)" strokeWidth={1.25} />
            <Tooltip
              isAnimationActive={false}
              labelFormatter={(label) => formatEtStamp(Number(label))}
              formatter={(value, name) => [formatPct(Number(value)), nameByMint.get(String(name)) ?? String(name)]}
              contentStyle={{
                background: "var(--popover)",
                border: "none",
                borderRadius: 12,
                boxShadow: "0 0 0 1px rgb(0 0 0 / 0.06), 0 8px 24px -4px rgb(0 0 0 / 0.12)",
                color: "var(--popover-foreground)",
                fontFamily: "var(--font-inter)",
                fontVariantNumeric: "tabular-nums",
                fontSize: 12,
                padding: "8px 12px",
              }}
              labelStyle={{ color: "var(--muted-foreground)" }}
              cursor={{ stroke: "var(--muted-foreground)", strokeDasharray: "3 3" }}
            />
            {series.map((item, index) => {
              const style = seriesStyle(index);
              return (
                <Line
                  key={item.mint}
                  dataKey={item.mint}
                  name={item.mint}
                  type="monotone"
                  stroke={style.stroke}
                  strokeDasharray={style.dash}
                  strokeWidth={2}
                  strokeLinecap="round"
                  dot={false}
                  activeDot={{ r: 4.5, stroke: "var(--card)", strokeWidth: 2 }}
                  connectNulls
                  isAnimationActive={false}
                />
              );
            })}
          </LineChart>
        </ResponsiveContainer>
      </div>
      <ul className="flex flex-wrap gap-x-5 gap-y-2 text-xs text-muted-foreground">
        {series.map((item, index) => {
          const style = seriesStyle(index);
          return (
            <li key={item.mint} className="inline-flex items-center gap-2">
              <svg aria-hidden width={24} height={8} viewBox="0 0 24 8">
                <line x1={0} x2={24} y1={4} y2={4} stroke={style.stroke} strokeWidth={2} strokeDasharray={style.dash} />
              </svg>
              {item.issuerName}
            </li>
          );
        })}
        <li className="inline-flex items-center gap-2">
          <span aria-hidden className="hatch inline-block h-3 w-6 rounded-sm border" />
          Market closed or extended hours (drift, not tradable)
        </li>
      </ul>
    </div>
  );
}
