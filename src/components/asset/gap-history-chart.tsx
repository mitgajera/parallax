"use client";

import { useId } from "react";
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

const AXIS_TICK = { fill: "var(--muted-foreground)", fontSize: 12, fontFamily: "var(--font-geist-mono)" };

function includeZero(bound: "min" | "max") {
  return (value: number) => (bound === "min" ? Math.min(value, 0) : Math.max(value, 0));
}

export function GapHistoryChart({ rows, series, ranges, from, to, ticks }: GapHistoryChartProps) {
  const hatchId = `history-hatch-${useId().replace(/[^a-zA-Z0-9_-]/g, "")}`;
  const nameByMint = new Map(series.map((item) => [item.mint, item.issuerName]));

  return (
    <div className="flex flex-col gap-3">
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
          <LineChart data={rows} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
            <CartesianGrid stroke="var(--border)" strokeOpacity={0.6} vertical={false} />
            {ranges.map((range) => (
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
              domain={[from, to]}
              ticks={ticks}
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
                border: "1px solid var(--border)",
                borderRadius: "var(--radius)",
                color: "var(--popover-foreground)",
                fontFamily: "var(--font-geist-mono)",
                fontSize: 12,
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
                  strokeWidth={1.75}
                  dot={false}
                  activeDot={{ r: 3 }}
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
