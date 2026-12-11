import type { ReactNode } from "react";
import type { Tone } from "@/lib/verdict";
import { gapArrow, gaugeMark, type GaugeMark } from "./gauge-model";
import { GAUGE_GEOMETRY, ghostOffset, scaleTicks, type GaugeSize, type TickKind } from "./gauge-scale";

export interface GaugeFigureProps {
  id: string;
  ticker: string;
  gapPct: number | null;
  tradable: boolean;
  tone: Tone;
  size?: GaugeSize;
  ariaLabel: string;
  renderGhost?: (content: ReactNode, offset: number) => ReactNode;
  className?: string;
}

const GHOST_FILL: Record<GaugeMark, string> = {
  premium: "var(--premium)",
  discount: "var(--discount)",
  in_focus: "var(--premium)",
  drift: "none",
  none: "none",
};

const TICK_LENGTH: Record<TickKind, "minorTick" | "midTick" | "majorTick"> = {
  minor: "minorTick",
  mid: "midTick",
  major: "majorTick",
  centre: "majorTick",
};

function staticGhost(content: ReactNode, offset: number) {
  return <g transform={`translate(${offset} 0)`}>{content}</g>;
}

export function GaugeFigure({ id, ticker, gapPct, tradable, tone, size = "lg", ariaLabel, renderGhost = staticGhost, className }: GaugeFigureProps) {
  const g = GAUGE_GEOMETRY[size];
  const centreX = g.width / 2;
  const patchWidth = g.width - g.inset * 2;
  const radius = g.patchHeight / 2;
  const textY = g.patchTop + g.patchHeight / 2;
  const markerY = g.patchTop + g.patchHeight * 0.17;
  const mark = gaugeMark({ gapPct, tradable, tone });
  const arrow = gapArrow(gapPct);
  const offset = ghostOffset(gapPct, g.halfSpan);
  const fogged = !tradable;
  const clipId = `${id}-clip`;
  const hatchId = `${id}-hatch`;
  const ticks = scaleTicks(centreX, g.halfSpan, g.minTickSpacing);
  const ghostColour = mark === "drift" ? "var(--drift)" : GHOST_FILL[mark];
  const unit = g.markerSize;

  const ghost = (
    <g aria-hidden>
      {mark === "drift" ? (
        <text
          x={centreX}
          y={textY}
          textAnchor="middle"
          dominantBaseline="central"
          fontSize={g.tickerSize}
          fill="none"
          stroke="var(--drift)"
          strokeWidth={1.25}
          strokeDasharray="4 3"
          style={{ fontFamily: "var(--font-inter)", fontWeight: 600, letterSpacing: "-0.04em" }}
        >
          {ticker}
        </text>
      ) : (
        <text
          x={centreX}
          y={textY}
          textAnchor="middle"
          dominantBaseline="central"
          fontSize={g.tickerSize}
          fill={ghostColour}
          fillOpacity={0.8}
          style={{ fontFamily: "var(--font-inter)", fontWeight: 600, letterSpacing: "-0.04em" }}
        >
          {ticker}
        </text>
      )}
      {arrow && (
        <g transform={`translate(${centreX - unit} ${markerY - unit / 2})`} stroke={ghostColour} fill="none" strokeWidth={unit / 6} strokeLinecap="round">
          <path d={`M${unit * 0.1} ${unit / 2} H${unit * 0.7} ${arrow === "up_right" ? `M${unit * 0.4} ${unit * 0.2} V${unit * 0.8}` : ""}`} />
          <path
            d={
              arrow === "up_right"
                ? `M${unit * 1.1} ${unit * 0.9} L${unit * 1.9} ${unit * 0.1} M${unit * 1.4} ${unit * 0.1} H${unit * 1.9} V${unit * 0.6}`
                : `M${unit * 1.9} ${unit * 0.1} L${unit * 1.1} ${unit * 0.9} M${unit * 1.1} ${unit * 0.4} V${unit * 0.9} H${unit * 1.6}`
            }
          />
        </g>
      )}
    </g>
  );

  return (
    <svg
      role="img"
      aria-label={ariaLabel}
      viewBox={`0 0 ${g.width} ${g.height}`}
      className={className}
      preserveAspectRatio="xMidYMid meet"
    >
      <defs>
        <clipPath id={clipId}>
          <rect x={g.inset} y={g.patchTop} width={patchWidth} height={g.patchHeight} rx={radius} />
        </clipPath>
        <pattern id={hatchId} width={7} height={7} patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
          <line x1={0} y1={0} x2={0} y2={7} stroke="var(--drift)" strokeOpacity={0.35} strokeWidth={1.5} />
        </pattern>
      </defs>

      <rect
        x={g.inset}
        y={g.patchTop}
        width={patchWidth}
        height={g.patchHeight}
        rx={radius}
        fill={fogged ? "var(--muted)" : "var(--raised)"}
        stroke="var(--border)"
      />
      {fogged && <rect x={g.inset} y={g.patchTop} width={patchWidth} height={g.patchHeight} rx={radius} fill={`url(#${hatchId})`} />}

      <g clipPath={`url(#${clipId})`}>
        <line
          x1={centreX}
          x2={centreX}
          y1={g.patchTop}
          y2={g.patchTop + g.patchHeight * 0.14}
          stroke={mark === "in_focus" ? "var(--brass)" : "var(--border)"}
          strokeWidth={mark === "in_focus" ? 3 : 1.5}
          strokeLinecap="round"
        />
        {mark !== "none" && renderGhost(ghost, offset)}
        <text
          x={centreX}
          y={textY}
          textAnchor="middle"
          dominantBaseline="central"
          fontSize={g.tickerSize}
          fill={fogged ? "var(--drift)" : "var(--foreground)"}
          style={{ fontFamily: "var(--font-inter)", fontWeight: 600, letterSpacing: "-0.04em" }}
          aria-hidden
        >
          {ticker}
        </text>
        {mark === "in_focus" && (
          <circle cx={centreX} cy={g.patchTop + g.patchHeight * 0.14 + 4} r={2.5} fill="var(--brass)" />
        )}
      </g>

      <g aria-hidden>
        <line x1={centreX - g.halfSpan} x2={centreX + g.halfSpan} y1={g.scaleTop} y2={g.scaleTop} stroke="var(--border)" />
        {ticks.map((tick) => (
          <line
            key={tick.pct}
            x1={tick.x}
            x2={tick.x}
            y1={g.scaleTop}
            y2={g.scaleTop + g[TICK_LENGTH[tick.kind]]}
            stroke={tick.kind === "centre" ? "var(--foreground)" : "var(--muted-foreground)"}
            strokeWidth={tick.kind === "minor" ? 0.75 : 1.25}
          />
        ))}
        {ticks
          .filter((tick) => tick.label)
          .map((tick) => (
            <text
              key={`label-${tick.pct}`}
              x={tick.x}
              y={g.labelY}
              textAnchor="middle"
              fontSize={g.labelSize}
              fill="var(--muted-foreground)"
              style={{ fontFamily: "var(--font-inter)", fontVariantNumeric: "tabular-nums" }}
            >
              {tick.label}
            </text>
          ))}
      </g>
    </svg>
  );
}
