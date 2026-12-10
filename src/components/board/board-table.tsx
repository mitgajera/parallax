import Link from "next/link";
import { TickerAvatar } from "@/components/ticker-avatar";
import { formatAgo, formatCompactUsd, formatUsd } from "@/lib/format";
import type { BoardRow } from "@/lib/queries/board";
import { cn } from "@/lib/utils";
import { verdictView } from "@/lib/verdict";
import { GapReadout } from "./gap-readout";

const HEAD = "sticky top-16 z-10 border-b bg-card px-4 py-3 text-xs font-medium text-muted-foreground first:rounded-tl-[inherit] last:rounded-tr-[inherit]";
const CELL = "border-b px-4 py-3 align-middle group-last:border-b-0";
const WIDE_ONLY = "hidden xl:table-cell";

interface BoardTableProps {
  rows: readonly BoardRow[];
  now: number;
}

export function BoardTable({ rows, now }: BoardTableProps) {
  return (
    <div className="panel hidden md:block">
      <table className="w-full border-separate border-spacing-0 text-sm">
        <caption className="sr-only">Tokenized assets with token price, real price and gap</caption>
        <thead>
          <tr>
            <th scope="col" className={cn(HEAD, "text-left")}>Asset</th>
            <th scope="col" className={cn(HEAD, WIDE_ONLY, "text-left")}>Issuer</th>
            <th scope="col" className={cn(HEAD, "text-right")}>Token, per share</th>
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
    </div>
  );
}

function BoardTableRow({ row, now }: { row: BoardRow; now: number }) {
  const view = verdictView(row);
  return (
    <tr className="group relative transition-colors duration-100 hover:bg-raised">
      <td className={CELL}>
        <Link
          href={`/asset/${row.rwaId}`}
          className="flex min-w-0 items-center gap-3 outline-none after:absolute after:inset-0 focus-visible:after:ring-2 focus-visible:after:ring-ring focus-visible:after:ring-inset"
        >
          <TickerAvatar ticker={row.ticker} />
          <span className="flex min-w-0 flex-col gap-0.5">
            <span className="font-semibold tracking-tight">{row.ticker}</span>
            <span className="max-w-56 truncate text-xs text-muted-foreground xl:max-w-64">
              {row.assetName}
              <span className="xl:hidden"> · {row.issuerName}</span>
            </span>
          </span>
        </Link>
      </td>
      <td className={cn(CELL, WIDE_ONLY)}>
        <span className="inline-flex h-6 items-center rounded-full bg-muted px-2.5 text-xs whitespace-nowrap text-muted-foreground">{row.issuerName}</span>
      </td>
      <td className={cn(CELL, "num text-right")}>{formatUsd(row.tokenPriceUsd)}</td>
      <td className={cn(CELL, "num text-right")}>
        {row.referencePrice === null ? <span className="text-xs text-muted-foreground">No reference</span> : formatUsd(row.referencePrice)}
      </td>
      <td className={cn(CELL, "text-right")}>
        <GapReadout gapPct={row.gapPct} view={view} />
      </td>
      <td className={cn(CELL, WIDE_ONLY, "num text-right text-muted-foreground")}>
        {row.liquidityUsd === null ? "Unknown" : formatCompactUsd(row.liquidityUsd)}
      </td>
      <td className={cn(CELL, "num text-right text-xs whitespace-nowrap text-muted-foreground")}>{formatAgo(row.observedAt, now)}</td>
    </tr>
  );
}
