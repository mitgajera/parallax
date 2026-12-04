"use client";

import { motion, useReducedMotion } from "motion/react";
import { formatPct } from "@/lib/format";
import type { LadderRow } from "@/lib/trade/types";
import { cn } from "@/lib/utils";
import { segmentBox, waterfallScale, waterfallSegments, type WaterfallSegment } from "./opportunity-model";

function barClass(segment: WaterfallSegment): string {
  if (segment.kind === "gross") return "bg-foreground/70";
  if (segment.kind === "cost") return "bg-muted-foreground/45";
  return segment.valuePct >= 0 ? "bg-premium" : "bg-discount";
}

function valueClass(segment: WaterfallSegment): string {
  if (segment.kind === "net") return segment.valuePct >= 0 ? "text-premium" : "text-discount";
  return segment.kind === "cost" ? "text-muted-foreground" : "text-foreground";
}

function growFrom(segment: WaterfallSegment): "left" | "right" {
  return segment.toPct >= segment.fromPct ? "left" : "right";
}

export function NetWaterfall({ row, className }: { row: LadderRow; className?: string }) {
  const reduceMotion = useReducedMotion();
  const segments = waterfallSegments(row);
  const scale = waterfallScale(segments);
  const zeroLeft = ((0 - scale.minPct) / (scale.maxPct - scale.minPct)) * 100;

  return (
    <figure className={cn("flex flex-col gap-1.5", className)}>
      <figcaption className="sr-only">
        Gross gap {formatPct(row.grossPct)}, minus entry cost {formatPct(row.entryCostPct)}, minus exit cost {formatPct(row.exitCostPct)}, net edge{" "}
        {formatPct(row.netPct)}.
      </figcaption>
      <ul aria-hidden className="flex flex-col gap-1.5">
        {segments.map((segment, index) => {
          const box = segmentBox(segment, scale);
          return (
            <li
              key={segment.key}
              className={cn("grid grid-cols-[5.5rem_1fr_4.5rem] items-center gap-2 text-xs", segment.kind === "net" && "border-t pt-1.5")}
            >
              <span className={cn(segment.kind === "net" ? "font-medium text-foreground" : "text-muted-foreground")}>{segment.label}</span>
              <span className="relative h-3 rounded-sm bg-muted/60">
                <span className="absolute inset-y-0 w-px bg-border" style={{ left: `${zeroLeft}%` }} />
                <motion.span
                  className={cn("absolute inset-y-0 rounded-sm", barClass(segment))}
                  style={{ left: `${box.leftPct}%`, width: `${Math.max(box.widthPct, 0.5)}%`, originX: growFrom(segment) === "left" ? 0 : 1 }}
                  initial={reduceMotion ? false : { scaleX: 0 }}
                  animate={{ scaleX: 1 }}
                  transition={{ duration: 0.28, delay: index * 0.14, ease: "easeOut" }}
                />
              </span>
              <span className={cn("num text-right", valueClass(segment), segment.kind === "net" && "font-medium")}>
                {segment.kind === "cost" && segment.valuePct <= 0 ? `−${Math.abs(segment.valuePct).toFixed(2)}%` : formatPct(segment.valuePct)}
              </span>
            </li>
          );
        })}
      </ul>
    </figure>
  );
}
