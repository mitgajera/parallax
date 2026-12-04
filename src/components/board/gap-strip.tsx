import Link from "next/link";
import { GapBar } from "@/components/gap-bar";
import type { SessionState } from "@/lib/domain/types";
import { formatUsd } from "@/lib/format";
import type { BoardRow } from "@/lib/queries/board";
import { verdictView } from "@/lib/verdict";
import { biggestRealGaps, noTradableGapsCopy } from "./board-model";
import { GapReadout } from "./gap-readout";

interface GapStripProps {
  rows: readonly BoardRow[];
  equities: SessionState | null;
  now: number;
}

export function GapStrip({ rows, equities, now }: GapStripProps) {
  const gaps = biggestRealGaps(rows);
  return (
    <section aria-labelledby="real-gaps-heading" className="flex flex-col gap-3">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h2 id="real-gaps-heading" className="font-display-wide text-base font-semibold tracking-tight">
          Biggest real gaps
        </h2>
        <p className="text-xs text-muted-foreground">Tradable now, measured against a live reference price.</p>
      </div>
      {gaps.length === 0 ? (
        <div className="hatch rounded-lg border border-dashed px-4 py-6">
          <p className="text-sm font-medium">No tradable gaps right now.</p>
          <p className="mt-1 text-sm text-muted-foreground">{noTradableGapsCopy(equities, now)}</p>
        </div>
      ) : (
        <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
          {gaps.map((row) => (
            <li key={row.mint}>
              <GapCard row={row} />
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function GapCard({ row }: { row: BoardRow }) {
  const view = verdictView(row);
  return (
    <Link
      href={`/asset/${row.rwaId}`}
      className="flex h-full flex-col gap-3 rounded-lg border bg-card p-4 outline-none transition-colors hover:bg-raised focus-visible:ring-2 focus-visible:ring-ring"
    >
      <span className="flex items-start justify-between gap-3">
        <span className="flex min-w-0 flex-col">
          <span className="font-semibold">{row.ticker}</span>
          <span className="truncate text-xs text-muted-foreground">{row.issuerName}</span>
        </span>
        <GapReadout gapPct={row.gapPct} view={view} size="lg" className="shrink-0" />
      </span>
      <GapBar gapPct={row.gapPct} tone={view.tone} tradable={view.tradable} label={view.label} className="w-full" />
      <span className="num flex justify-between gap-2 text-xs text-muted-foreground">
        <span>Token {formatUsd(row.tokenPriceUsd)}</span>
        <span>Real {formatUsd(row.referencePrice)}</span>
      </span>
    </Link>
  );
}
