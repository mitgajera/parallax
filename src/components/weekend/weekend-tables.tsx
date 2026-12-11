import { RollingNumber } from "@/components/rolling-number";
import { TokenLogo } from "@/components/token-logo";
import { imageForMint } from "@/lib/token-images";
import { Check, X } from "lucide-react";
import Link from "next/link";
import { formatAgo, formatPct, formatUsd } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { ScoredRow, WeekendRow } from "@/lib/weekend/model";

export type PendingRow = Extract<WeekendRow, { status: "pending" }>;

const LINK = "rounded-sm font-medium hover:underline underline-offset-4 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none";
const TH = "px-3 py-2 text-right font-medium whitespace-nowrap";
const TD = "px-3 py-2 text-right whitespace-nowrap";

function moveClass(value: number): string {
  return value > 0 ? "text-premium" : value < 0 ? "text-discount" : "text-muted-foreground";
}

function AssetCell({ row }: { row: WeekendRow }) {
  return (
    <div className="flex min-w-0 items-center gap-2.5">
      <TokenLogo src={imageForMint(row.mint)} ticker={row.ticker} size={28} />
      <div className="flex min-w-0 flex-col">
      <Link href={`/asset/${encodeURIComponent(row.rwaId)}`} className={cn(LINK, "truncate")}>
        {row.ticker}
      </Link>
      <span className="truncate text-xs text-muted-foreground">
        {row.tokenSymbol} · {row.issuerName}
        {row.issuerCount > 1 ? ` +${row.issuerCount - 1}` : ""}
      </span>
      </div>
    </div>
  );
}

function Direction({ hit }: { hit: boolean }) {
  return hit ? (
    <span className="inline-flex items-center gap-1 text-premium">
      <Check aria-hidden className="size-3.5" />
      Right
    </span>
  ) : (
    <span className="inline-flex items-center gap-1 text-discount">
      <X aria-hidden className="size-3.5" />
      Wrong
    </span>
  );
}

function signedPoints(value: number): string {
  return `${value > 0 ? "+" : value < 0 ? "−" : ""}${Math.abs(value).toFixed(2)}`;
}

export function ScoredTable({ rows, caption }: { rows: ScoredRow[]; caption: string }) {
  return (
    <>
      <div className="hidden overflow-x-auto rounded-xl border md:block">
        <table className="num w-full text-sm">
          <caption className="sr-only">{caption}</caption>
          <thead className="border-b bg-muted/40 text-xs text-muted-foreground">
            <tr>
              <th scope="col" className={cn(TH, "text-left")}>
                Asset
              </th>
              <th scope="col" className={TH}>
                Friday close
              </th>
              <th scope="col" className={TH}>
                Implied open
              </th>
              <th scope="col" className={TH}>
                Actual open
              </th>
              <th scope="col" className={TH}>
                Implied
              </th>
              <th scope="col" className={TH}>
                Actual
              </th>
              <th scope="col" className={TH}>
                Error
              </th>
              <th scope="col" className={TH}>
                Direction
              </th>
            </tr>
          </thead>
          <tbody className="divide-y">
            {rows.map((row) => (
              <tr key={row.mint} className="hover:bg-muted/30">
                <th scope="row" className="max-w-56 px-3 py-2 text-left font-normal">
                  <AssetCell row={row} />
                </th>
                <td className={TD}><RollingNumber value={formatUsd(row.fridayClose)} /></td>
                <td className={TD}><RollingNumber value={formatUsd(row.impliedOpen)} /></td>
                <td className={TD}><RollingNumber value={formatUsd(row.actualOpen)} /></td>
                <td className={cn(TD, moveClass(row.impliedMovePct))}><RollingNumber value={formatPct(row.impliedMovePct)} /></td>
                <td className={cn(TD, moveClass(row.actualMovePct))}><RollingNumber value={formatPct(row.actualMovePct)} /></td>
                <td className={TD}>{signedPoints(row.errorPct)} pts</td>
                <td className={TD}>
                  <Direction hit={row.directionCorrect} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <ul aria-label={caption} className="num flex flex-col divide-y rounded-xl border md:hidden">
        {rows.map((row) => (
          <li key={row.mint} className="flex flex-col gap-2 px-4 py-3">
            <div className="flex items-start justify-between gap-3">
              <AssetCell row={row} />
              <span className="text-xs">
                <Direction hit={row.directionCorrect} />
              </span>
            </div>
            <dl className="grid grid-cols-3 gap-2 text-xs">
              <div>
                <dt className="text-muted-foreground">Implied</dt>
                <dd className={moveClass(row.impliedMovePct)}><RollingNumber value={formatPct(row.impliedMovePct)} /></dd>
              </div>
              <div>
                <dt className="text-muted-foreground">Actual</dt>
                <dd className={moveClass(row.actualMovePct)}><RollingNumber value={formatPct(row.actualMovePct)} /></dd>
              </div>
              <div>
                <dt className="text-muted-foreground">Error</dt>
                <dd>{signedPoints(row.errorPct)} pts</dd>
              </div>
            </dl>
          </li>
        ))}
      </ul>
    </>
  );
}

export function PendingTable({ rows, now, caption }: { rows: PendingRow[]; now: number; caption: string }) {
  return (
    <div className="overflow-x-auto rounded-xl border">
      <table className="num w-full text-sm">
        <caption className="sr-only">{caption}</caption>
        <thead className="border-b bg-muted/40 text-xs text-muted-foreground">
          <tr>
            <th scope="col" className={cn(TH, "text-left")}>
              Asset
            </th>
            <th scope="col" className={cn(TH, "hidden sm:table-cell")}>
              Friday close
            </th>
            <th scope="col" className={TH}>
              Implied open
            </th>
            <th scope="col" className={TH}>
              Implied move
            </th>
            <th scope="col" className={cn(TH, "hidden md:table-cell")}>
              Token price
            </th>
          </tr>
        </thead>
        <tbody className="divide-y">
          {rows.map((row) => (
            <tr key={row.mint} className="hover:bg-muted/30">
              <th scope="row" className="max-w-48 px-3 py-2 text-left font-normal">
                <AssetCell row={row} />
              </th>
              <td className={cn(TD, "hidden sm:table-cell")}><RollingNumber value={formatUsd(row.fridayClose)} /></td>
              <td className={TD}><RollingNumber value={formatUsd(row.impliedOpen)} /></td>
              <td className={cn(TD, moveClass(row.impliedMovePct))}><RollingNumber value={formatPct(row.impliedMovePct)} /></td>
              <td className={cn(TD, "hidden text-muted-foreground md:table-cell")}>{formatAgo(row.tokenLatestAt, now)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
