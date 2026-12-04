"use client";

import { ArrowDownLeft, ArrowUpRight } from "lucide-react";
import { motion, useReducedMotion, useSpring } from "motion/react";
import { useEffect, useId, type ReactNode } from "react";
import { cn } from "@/lib/utils";
import type { Tone } from "@/lib/verdict";
import { GaugeFigure } from "./gauge-figure";
import { gapArrow, gaugeAriaLabel, gaugeHeading, gaugeMark, readoutSegments, type GaugeReadout } from "./gauge-model";
import { GAUGE_GEOMETRY, ghostOffset, type GaugeSize } from "./gauge-scale";

export interface ParallaxGaugeProps {
  ticker: string;
  gapPct: number | null;
  tradable: boolean;
  tone: Tone;
  label: string;
  detail: string;
  readout?: GaugeReadout | null;
  opensIn?: string | null;
  size?: GaugeSize;
  className?: string;
}

const FOCUS_PULL = { visualDuration: 0.4, bounce: 0.15 };

export function ParallaxGauge({ ticker, gapPct, tradable, tone, label, detail, readout = null, opensIn = null, size = "lg", className }: ParallaxGaugeProps) {
  const id = `gauge-${useId().replace(/[^a-zA-Z0-9_-]/g, "")}`;
  const reduceMotion = useReducedMotion();
  const target = ghostOffset(gapPct, GAUGE_GEOMETRY[size].halfSpan);
  const x = useSpring(target, FOCUS_PULL);

  useEffect(() => {
    if (reduceMotion) x.jump(target);
    else x.set(target);
  }, [target, reduceMotion, x]);

  const heading = gaugeHeading({ tradable, tone, label, detail, opensIn });
  const segments = readout ? readoutSegments({ gapPct, tradable, readout }) : null;
  const ariaLabel = gaugeAriaLabel({ ticker, heading, segments, tradable });
  const renderGhost = (content: ReactNode) => <motion.g style={{ x }}>{content}</motion.g>;

  return (
    <figure className={cn("flex w-full flex-col gap-3", className)}>
      <GaugeFigure
        id={id}
        ticker={ticker}
        gapPct={gapPct}
        tradable={tradable}
        tone={tone}
        size={size}
        ariaLabel={ariaLabel}
        renderGhost={renderGhost}
        className="h-auto w-full"
      />
      {segments && (
        <figcaption className="flex flex-col gap-1">
          <p className="text-sm">
            <span className={cn("font-medium", tradable ? "text-foreground" : "text-drift")}>{heading.title}</span>
            {heading.note && <span className="text-muted-foreground"> · {heading.note}</span>}
          </p>
          <Readout segments={segments} gapPct={gapPct} tradable={tradable} tone={tone} />
        </figcaption>
      )}
    </figure>
  );
}

function Readout({ segments, gapPct, tradable, tone }: { segments: string[]; gapPct: number | null; tradable: boolean; tone: Tone }) {
  const [gap, ...rest] = segments;
  const arrow = gapArrow(gapPct);
  const mark = gaugeMark({ gapPct, tradable, tone });
  const Arrow = arrow === "up_right" ? ArrowUpRight : arrow === "down_left" ? ArrowDownLeft : null;

  return (
    <p className="num flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-muted-foreground">
      <span
        className={cn(
          "inline-flex items-center gap-1 font-medium",
          mark === "premium" && "text-premium",
          mark === "discount" && "text-discount",
          mark === "in_focus" && "text-foreground",
          (mark === "drift" || mark === "none") && "text-drift",
        )}
      >
        {Arrow && <Arrow aria-hidden className="size-3.5" />}
        {gap}
      </span>
      {rest.map((segment) => (
        <span key={segment}>{segment}</span>
      ))}
    </p>
  );
}
