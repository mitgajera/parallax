import { formatPct, formatUsd } from "@/lib/format";
import type { PriceTrace } from "@/lib/queries/trace";
import { cn } from "@/lib/utils";
import { GapGlyph } from "../gap-glyph";
import { traceGeometry } from "./trace-model";

const W = 560;
const H = 300;
const AXIS = 28;
const LABEL_ROOM = 96;
const MIN_LABEL_SPACING = 22;

const NY_HOUR = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", hour: "numeric", hour12: true });

function ticks(trace: PriceTrace): { x: number; label: string }[] {
  const first = trace.points[0].t;
  const last = trace.points[trace.points.length - 1].t;
  return [0, 0.25, 0.5, 0.75, 1].map((x) => ({ x, label: x === 1 ? "Now" : `${NY_HOUR.format(first + (last - first) * x)} ET` }));
}

export function TraceChart({ trace, showGap = true }: { trace: PriceTrace; showGap?: boolean }) {
  const geometry = traceGeometry(trace.points, W, H);
  const last = trace.points[trace.points.length - 1];
  if (!geometry || !last) return null;

  const above = last.gapPct >= 0;
  const tokenColor = above ? "var(--premium)" : "var(--discount)";
  const crowded = Math.abs(geometry.last.tokenY - geometry.last.realY) < MIN_LABEL_SPACING;
  const tokenLabelY = crowded ? geometry.last.tokenY + (above ? -12 : 12) : geometry.last.tokenY;
  const realLabelY = crowded ? geometry.last.realY + (above ? 12 : -12) : geometry.last.realY;

  return (
    <figure className="flex flex-col gap-5">
      <figcaption className="flex flex-wrap items-end justify-between gap-x-6 gap-y-2">
        <span className="flex flex-col gap-0.5">
          <span className="text-sm font-medium">
            {trace.symbol} <span className="font-normal text-muted-foreground">by {trace.issuerName}</span>
          </span>
          <span className="text-xs text-muted-foreground">Token vs the real {trace.ticker} share, last 24 hours</span>
        </span>
        {showGap && (
        <span className="flex items-baseline gap-2">
          <span className={cn("num inline-flex items-center gap-2 text-3xl font-medium tracking-tight", above ? "text-premium" : "text-discount")}>
            <GapGlyph up={above} />
            {formatPct(last.gapPct)}
          </span>
          <span className="text-xs text-muted-foreground">{above ? "above" : "below"} real</span>
        </span>
        )}
      </figcaption>
      <svg
        viewBox={`0 0 ${W + LABEL_ROOM} ${H + AXIS}`}
        role="img"
        aria-label={`${trace.symbol} token ${formatUsd(last.token)} against real ${trace.ticker} ${formatUsd(last.real)}, gap ${formatPct(last.gapPct)}`}
        className="h-auto w-full overflow-visible"
      >
        <defs>
          <pattern id="closed-hatch" width="7" height="7" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
            <line x1="0" y1="0" x2="0" y2="7" stroke="var(--border)" strokeWidth="2" />
          </pattern>
        </defs>
        {geometry.closedSpans.map((span) => (
          <rect key={span.x} x={span.x} y={0} width={span.width} height={H} fill="url(#closed-hatch)" />
        ))}
        {geometry.bands.map((band, i) => (
          <path key={i} d={band.d} fill={band.sign > 0 ? "var(--premium)" : "var(--discount)"} fillOpacity={0.16} />
        ))}
        <line x1={0} y1={H + 0.5} x2={W} y2={H + 0.5} stroke="var(--border)" />
        {ticks(trace).map((tick) => (
          <text key={tick.x} x={tick.x * W} y={H + 20} textAnchor={tick.x === 0 ? "start" : tick.x === 1 ? "end" : "middle"} fontSize={11} fill="var(--muted-foreground)" style={{ fontFamily: "var(--font-geist-mono)" }}>
            {tick.label}
          </text>
        ))}
        <path d={geometry.realPath} fill="none" stroke="var(--foreground)" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
        <path d={geometry.tokenPath} fill="none" stroke={tokenColor} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
        <circle cx={geometry.last.x} cy={geometry.last.realY} r={4} fill="var(--foreground)" stroke="var(--card)" strokeWidth={2} />
        <circle cx={geometry.last.x} cy={geometry.last.tokenY} r={4} fill={tokenColor} stroke="var(--card)" strokeWidth={2} />
        <text x={W + 12} y={tokenLabelY} dominantBaseline="middle" fontSize={12} fill={tokenColor} style={{ fontFamily: "var(--font-geist-mono)" }}>
          {formatUsd(last.token)}
        </text>
        <text x={W + 12} y={realLabelY} dominantBaseline="middle" fontSize={12} fill="var(--foreground)" style={{ fontFamily: "var(--font-geist-mono)" }}>
          {formatUsd(last.real)}
        </text>
      </svg>
      <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-muted-foreground">
        <span className="inline-flex items-center gap-2">
          <span aria-hidden className="h-0.5 w-4 rounded-full" style={{ background: tokenColor }} />
          Token, per share
        </span>
        <span className="inline-flex items-center gap-2">
          <span aria-hidden className="h-0.5 w-4 rounded-full bg-foreground" />
          Real price
        </span>
        <span className="inline-flex items-center gap-2">
          <span aria-hidden className="size-3 rounded-sm border bg-[repeating-linear-gradient(45deg,var(--border)_0_2px,transparent_2px_5px)]" />
          Market closed, gap not tradable
        </span>
      </div>
    </figure>
  );
}
