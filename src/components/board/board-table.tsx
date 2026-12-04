import Link from "next/link";
import { GapBar } from "@/components/gap-bar";
import { formatAgo, formatCompactUsd, formatUsd } from "@/lib/format";
import type { BoardRow } from "@/lib/queries/board";
import { cn } from "@/lib/utils";
import { verdictView } from "@/lib/verdict";
import { GapReadout } from "./gap-readout";

const HEAD = "sticky top-14 z-10 border-b bg-background px-3 py-2 text-xs font-medium text-muted-foreground";
const CELL = "border-b px-3 py-3 align-middle";
const WIDE_ONLY = "hidden xl:table-cell";

interface BoardTableProps {
  rows: readonly BoardRow[];
  now: number;
}

export function BoardTable({ rows, now }: BoardTableProps) {
  return (
    <table className="hidden w-full border-separate border-spacing-0 text-sm md:table">
      <caption className="sr-only">Tokenized assets with token price, real price and gap</caption>
      <thead>
        <tr>
          <th scope="col" className={cn(HEAD, "text-left")}>Asset</th>
          <th scope="col" className={cn(HEAD, WIDE_ONLY, "text-left")}>Issuer</th>
          <th scope="col" className={cn(HEAD, "text-right")}>Token price</th>
          <th scope="col" className={cn(HEAD, "text-right")}>Real price</th>
          <th scope="col" className={cn(HEAD, "text-right")}>Gap</th>
          <th scope="col" className={cn(HEAD, WIDE_ONLY, "text-right")}>Liquidity</th>
          <th scope="col" className={cn(HEAD, "text-right")}>Updated</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => (
          <BoardTableRow key={row.mint} row={row} now={now} />
        ))}
      </tbody>
    </table>
  );
}

function BoardTableRow({ row, now }: { row: BoardRow; now: number }) {
  const view = verdictView(row);
  return (
    <tr className="relative transition-colors hover:bg-raised">
      <td className={CELL}>
        <Link
          href={`/asset/${row.rwaId}`}
          className="flex min-w-0 flex-col outline-none after:absolute after:inset-0 after:rounded-sm focus-visible:after:ring-2 focus-visible:after:ring-ring focus-visible:after:ring-inset"
        >
          <span className="font-semibold">{row.ticker}</span>
          <span className="max-w-56 truncate text-xs text-muted-foreground xl:max-w-72">
            {row.assetName}
            <span className="xl:hidden"> · {row.issuerName}</span>
          </span>
        </Link>
      </td>
      <td className={cn(CELL, WIDE_ONLY, "whitespace-nowrap text-muted-foreground")}>{row.issuerName}</td>
      <td className={cn(CELL, "num text-right")}>{formatUsd(row.tokenPriceUsd)}</td>
      <td className={cn(CELL, "num text-right")}>
        {row.referencePrice === null ? <span className="text-xs text-muted-foreground">No reference</span> : formatUsd(row.referencePrice)}
      </td>
      <td className={CELL}>
        <div className="flex items-center justify-end gap-3">
          <GapBar gapPct={row.gapPct} tone={view.tone} tradable={view.tradable} label={view.label} className="w-16 xl:w-28" />
          <GapReadout gapPct={row.gapPct} view={view} className="w-20" />
        </div>
      </td>
      <td className={cn(CELL, WIDE_ONLY, "num text-right text-muted-foreground")}>
        {row.liquidityUsd === null ? "Unknown" : formatCompactUsd(row.liquidityUsd)}
      </td>
      <td className={cn(CELL, "num text-right text-xs whitespace-nowrap text-muted-foreground")}>{formatAgo(row.observedAt, now)}</td>
    </tr>
  );
}
