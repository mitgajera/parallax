import { RollingNumber } from "@/components/rolling-number";
import { GapGlyph } from "@/components/gap-glyph";
import { formatPct } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { Tone, VerdictView } from "@/lib/verdict";

export const TONE_TEXT: Record<Tone, string> = {
  premium: "text-premium",
  discount: "text-discount",
  drift: "text-drift",
  none: "text-muted-foreground",
};

const NEUTRAL_LABELS = new Set(["Stale", "Check"]);

export function gapChipClass(gapPct: number | null, view: VerdictView): string {
  if (gapPct === null || view.tone === "none") return "chip-drift";
  const side = gapPct >= 0 ? "premium" : "discount";
  if (view.tradable) return view.tone === "discount" ? "chip-discount" : "chip-premium";
  if (NEUTRAL_LABELS.has(view.label)) return "chip-drift";
  return cn("border border-dashed border-current bg-card", side === "premium" ? "text-premium" : "text-discount");
}

interface GapReadoutProps {
  gapPct: number | null;
  view: VerdictView;
  size?: "sm" | "lg";
  className?: string;
}

export function GapReadout({ gapPct, view, size = "sm", className }: GapReadoutProps) {
  const showGlyph = gapPct !== null && view.tone !== "none" && Math.abs(gapPct) >= 0.005;
  return (
    <span className={cn("inline-flex flex-col items-end gap-1 leading-none", className)}>
      <span
        className={cn(
          "num inline-flex items-center gap-1.5 rounded-full font-medium whitespace-nowrap",
          size === "lg" ? "h-8 px-3 text-base" : "h-6 px-2 text-[13px]",
          gapChipClass(gapPct, view),
        )}
      >
        {showGlyph && <GapGlyph up={gapPct > 0} />}
        {gapPct === null ? "n/a" : <RollingNumber value={formatPct(gapPct)} />}
      </span>
      <span className="text-[11px] text-muted-foreground" title={view.detail}>
        {view.tradable || view.tone === "none" ? view.label : `${view.label}, not tradable`}
      </span>
    </span>
  );
}
