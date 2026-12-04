import { formatPct } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { Tone } from "@/lib/verdict";

const FULL_SCALE_PCT = 10;
const LINEAR_UNTIL_PCT = 0.25;

export function gapPosition(gapPct: number): number {
  const magnitude = Math.log10(1 + Math.abs(gapPct) / LINEAR_UNTIL_PCT) / Math.log10(1 + FULL_SCALE_PCT / LINEAR_UNTIL_PCT);
  return Math.sign(gapPct) * Math.min(1, magnitude);
}

interface GapBarProps {
  gapPct: number | null;
  tone: Tone;
  tradable: boolean;
  label: string;
  className?: string;
}

export function GapBar({ gapPct, tone, tradable, label, className }: GapBarProps) {
  const position = gapPct === null ? 0 : gapPosition(gapPct);
  const width = `${(Math.abs(position) * 50).toFixed(2)}%`;
  const ariaLabel = gapPct === null ? label : `${label} ${formatPct(gapPct)}${tradable ? "" : ", not tradable"}`;

  return (
    <div
      role="img"
      aria-label={ariaLabel}
      className={cn("relative h-2 w-28 overflow-hidden rounded-full bg-muted", !tradable && "hatch", className)}
    >
      <span aria-hidden className="absolute inset-y-0 left-1/2 w-px bg-foreground/40" />
      {gapPct !== null && (
        <span
          aria-hidden
          className={cn(
            "absolute inset-y-0",
            position >= 0 ? "left-1/2 rounded-r-full" : "right-1/2 rounded-l-full",
            tradable && tone === "premium" && "bg-premium",
            tradable && tone === "discount" && "bg-discount",
            !tradable && "border border-dashed border-drift bg-transparent",
          )}
          style={{ width }}
        />
      )}
    </div>
  );
}
