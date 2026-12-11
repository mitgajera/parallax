import { RollingNumber } from "@/components/rolling-number";
import { ArrowDownLeft, ArrowUpRight } from "lucide-react";
import { gapArrow, gaugeMark } from "@/components/gauge/gauge-model";
import { formatPct } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { VerdictView } from "@/lib/verdict";

export function GapValue({ gapPct, verdict }: { gapPct: number | null; verdict: VerdictView }) {
  const mark = gaugeMark({ gapPct, tradable: verdict.tradable, tone: verdict.tone });
  const arrow = gapArrow(gapPct);
  const Arrow = arrow === "up_right" ? ArrowUpRight : arrow === "down_left" ? ArrowDownLeft : null;

  return (
    <span className="inline-flex flex-wrap items-center gap-x-2">
      <span
        className={cn(
          "num inline-flex items-center gap-0.5 font-medium",
          mark === "premium" && "text-premium",
          mark === "discount" && "text-discount",
          mark === "in_focus" && "text-foreground",
          (mark === "drift" || mark === "none") && "text-drift",
        )}
      >
        {Arrow && <Arrow aria-hidden className="size-3.5" />}
        <RollingNumber value={formatPct(gapPct)} />
      </span>
      <span className="text-xs text-muted-foreground">{verdict.label}</span>
    </span>
  );
}
