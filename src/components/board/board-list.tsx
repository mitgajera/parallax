import Link from "next/link";
import { GapBar } from "@/components/gap-bar";
import { formatUsd } from "@/lib/format";
import type { BoardRow } from "@/lib/queries/board";
import { verdictView } from "@/lib/verdict";
import { GapReadout } from "./gap-readout";

export function BoardList({ rows }: { rows: readonly BoardRow[] }) {
  return (
    <ul className="divide-y border-y md:hidden">
      {rows.map((row) => {
        const view = verdictView(row);
        return (
          <li key={row.mint}>
            <Link
              href={`/asset/${row.rwaId}`}
              className="flex flex-col gap-2 px-1 py-3 outline-none transition-colors hover:bg-raised focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
            >
              <span className="flex items-start justify-between gap-3">
                <span className="flex min-w-0 flex-col">
                  <span className="font-semibold">{row.ticker}</span>
                  <span className="truncate text-xs text-muted-foreground">
                    {row.assetName} · {row.issuerName}
                  </span>
                </span>
                <GapReadout gapPct={row.gapPct} view={view} className="shrink-0" />
              </span>
              <GapBar gapPct={row.gapPct} tone={view.tone} tradable={view.tradable} label={view.label} className="w-full" />
              <span className="num flex justify-between gap-3 text-xs text-muted-foreground">
                <span>Token {formatUsd(row.tokenPriceUsd)}</span>
                <span>Real {row.referencePrice === null ? "no reference" : formatUsd(row.referencePrice)}</span>
              </span>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
