import type { CSSProperties } from "react";
import { cn } from "@/lib/utils";

const HUES = [210, 260, 160, 30, 340, 190, 120, 290];

function hueFor(text: string): number {
  let hash = 0;
  for (const char of text) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  return HUES[hash % HUES.length];
}

export function TickerAvatar({ ticker, className, style }: { ticker: string; className?: string; style?: CSSProperties }) {
  const hue = hueFor(ticker);
  return (
    <span
      aria-hidden
      className={cn("inline-flex size-9 shrink-0 items-center justify-center rounded-full text-[11px] font-semibold tracking-tight", className)}
      style={{ backgroundColor: `oklch(0.95 0.03 ${hue})`, color: `oklch(0.38 0.09 ${hue})`, ...style }}
    >
      {ticker.slice(0, 4)}
    </span>
  );
}
