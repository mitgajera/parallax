import Link from "next/link";
import { TickerAvatar } from "@/components/ticker-avatar";
import { formatUsd } from "@/lib/format";
import type { BoardRow } from "@/lib/queries/board";
import { verdictView } from "@/lib/verdict";
import { GapReadout } from "./gap-readout";

export function BoardList({ rows }: { rows: readonly BoardRow[] }) {
  return (
    <ul className="panel divide-y overflow-hidden md:hidden">
      {rows.map((row) => {
        const view = verdictView(row);
        return (
          <li key={row.mint}>
            <Link
              href={`/asset/${row.rwaId}`}
              className="flex items-center gap-3 px-4 py-3 outline-none transition-colors hover:bg-raised focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
            >
              <TickerAvatar ticker={row.ticker} />
              <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                <span className="font-semibold tracking-tight">{row.ticker}</span>
                <span className="truncate text-xs text-muted-foreground">{row.issuerName}</span>
                <span className="num truncate text-xs text-muted-foreground">
                  {formatUsd(row.tokenPriceUsd)} vs {row.referencePrice === null ? "no reference" : formatUsd(row.referencePrice)}
                </span>
              </span>
              <GapReadout gapPct={row.gapPct} view={view} className="shrink-0" />
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
