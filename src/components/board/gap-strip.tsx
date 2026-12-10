import Link from "next/link";
import { GapBar } from "@/components/gap-bar";
import { TokenLogo } from "@/components/token-logo";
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
    <section aria-labelledby="real-gaps-heading" className="flex flex-col gap-4">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h2 id="real-gaps-heading" className="text-xl font-semibold tracking-[-0.03em]">
          Biggest real gaps
        </h2>
        <p className="text-sm text-muted-foreground">Tradable now, against a live reference price.</p>
      </div>
      {gaps.length === 0 ? (
        <div className="panel hatch px-6 py-8">
          <p className="font-medium">No tradable gaps right now.</p>
          <p className="mt-1 text-sm text-muted-foreground">{noTradableGapsCopy(equities, now)}</p>
        </div>
      ) : (
        <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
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
      className="panel flex h-full flex-col gap-5 p-5 outline-none transition-[transform,box-shadow] duration-150 hover:-translate-y-0.5 hover:shadow-md focus-visible:ring-2 focus-visible:ring-ring"
    >
      <span className="flex items-center gap-3">
        <TokenLogo src={row.image} ticker={row.ticker} />
        <span className="flex min-w-0 flex-col gap-0.5">
          <span className="font-semibold tracking-tight">{row.ticker}</span>
          <span className="truncate text-xs text-muted-foreground">{row.issuerName}</span>
        </span>
      </span>
      <GapReadout gapPct={row.gapPct} view={view} size="lg" className="items-start" />
      <GapBar gapPct={row.gapPct} tone={view.tone} tradable={view.tradable} label={view.label} className="w-full" />
      <span className="num flex justify-between gap-2 text-xs text-muted-foreground">
        <span>Token {formatUsd(row.tokenPriceUsd)}</span>
        <span>Real {formatUsd(row.referencePrice)}</span>
      </span>
    </Link>
  );
}
