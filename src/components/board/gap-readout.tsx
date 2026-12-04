import { ArrowDownLeft, ArrowUpRight } from "lucide-react";
import { formatPct } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { Tone, VerdictView } from "@/lib/verdict";

export const TONE_TEXT: Record<Tone, string> = {
  premium: "text-premium",
  discount: "text-discount",
  drift: "text-drift",
  none: "text-muted-foreground",
};

interface GapReadoutProps {
  gapPct: number | null;
  view: VerdictView;
  size?: "sm" | "lg";
  className?: string;
}

export function GapReadout({ gapPct, view, size = "sm", className }: GapReadoutProps) {
  const Arrow = view.tradable && view.tone === "premium" ? ArrowUpRight : view.tradable && view.tone === "discount" ? ArrowDownLeft : null;
  const showArrow = Arrow !== null && gapPct !== null && Math.abs(gapPct) >= 0.005;

  return (
    <span className={cn("inline-flex flex-col items-end leading-tight", className)}>
      <span className={cn("num inline-flex items-center gap-1 font-medium", TONE_TEXT[view.tone], size === "lg" ? "text-xl" : "text-sm")}>
        {showArrow && <Arrow aria-hidden className={size === "lg" ? "size-5" : "size-3.5"} />}
        {gapPct === null ? "n/a" : formatPct(gapPct)}
      </span>
      <span className={cn("text-xs", view.tradable ? "text-muted-foreground" : TONE_TEXT[view.tone])} title={view.detail}>
        {view.label}
      </span>
    </span>
  );
}
