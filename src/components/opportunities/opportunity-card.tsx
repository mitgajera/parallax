"use client";

import { RollingNumber } from "@/components/rolling-number";
import { TokenLogo } from "@/components/token-logo";
import { ArrowDownLeft, ArrowRight, ArrowUpRight } from "lucide-react";
import Link from "next/link";
import { useId, useState } from "react";
import { formatAgo, formatCompactUsd, formatNyTime, formatPct, formatUsd } from "@/lib/format";
import { MIN_ACTIONABLE_NET_PCT, type Opportunity } from "@/lib/trade/types";
import { cn } from "@/lib/utils";
import { NetWaterfall } from "./net-waterfall";
import { defaultSizeUsd, isActionable, ladderRowAt, sideCopy, sortedLadder, tradeHref } from "./opportunity-model";

function netClass(netPct: number): string {
  if (netPct >= MIN_ACTIONABLE_NET_PCT) return "text-premium";
  return netPct < 0 ? "text-discount" : "text-muted-foreground";
}

export function OpportunityCard({ opportunity, now }: { opportunity: Opportunity; now: number }) {
  const ladder = sortedLadder(opportunity.ladder);
  const [sizeUsd, setSizeUsd] = useState(() => defaultSizeUsd(opportunity));
  const selected = sizeUsd === null ? null : ladderRowAt(ladder, sizeUsd);
  const side = sideCopy(opportunity.side);
  const SideIcon = opportunity.side === "buy_token" ? ArrowDownLeft : ArrowUpRight;
  const headingId = useId();
  const sizeName = useId();

  return (
    <article aria-labelledby={headingId} className="flex flex-col gap-5 panel p-4 sm:p-5">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
        <TokenLogo mint={opportunity.mint} ticker={opportunity.ticker} size={40} />
        <div className="flex min-w-0 flex-col gap-1">
          <h3 id={headingId} className="flex flex-wrap items-baseline gap-x-2">
            <span className="text-lg font-semibold tracking-[-0.03em]">{opportunity.ticker}</span>
            <span className="truncate text-sm text-muted-foreground">{opportunity.assetName}</span>
          </h3>
          <p className="text-xs text-muted-foreground">
            {opportunity.issuerName} · <span className="num">{opportunity.tokenSymbol}</span>
          </p>
        </div>
        </div>
        <p
          className={cn(
            "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium",
            opportunity.side === "buy_token" ? "border-discount/40 text-discount" : "border-premium/40 text-premium",
          )}
        >
          <SideIcon aria-hidden className="size-3.5" />
          {side.title}
        </p>
      </header>

      <dl className="grid grid-cols-2 gap-x-4 gap-y-3 text-sm sm:grid-cols-4">
        <div className="flex flex-col gap-0.5">
          <dt className="text-xs text-muted-foreground">Gross gap</dt>
          <dd className="num"><RollingNumber value={formatPct(opportunity.grossPct)} /></dd>
        </div>
        <div className="flex flex-col gap-0.5">
          <dt className="text-xs text-muted-foreground">Best net</dt>
          <dd className={cn("num font-medium", opportunity.bestNetPct === null ? "text-muted-foreground" : netClass(opportunity.bestNetPct))}>
            <RollingNumber value={formatPct(opportunity.bestNetPct)} />
          </dd>
        </div>
        <div className="flex flex-col gap-0.5">
          <dt className="text-xs text-muted-foreground">Good up to</dt>
          <dd className="num">{opportunity.maxSizeUsd === null ? "No tested size" : formatCompactUsd(opportunity.maxSizeUsd)}</dd>
        </div>
        <div className="flex flex-col gap-0.5">
          <dt className="text-xs text-muted-foreground">Real price</dt>
          <dd className="num"><RollingNumber value={formatUsd(opportunity.referencePrice)} /></dd>
        </div>
      </dl>

      {ladder.length > 0 && sizeUsd !== null && (
        <fieldset className="flex flex-col gap-2">
          <legend className="mb-2 text-xs text-muted-foreground">Size</legend>
          <div className="flex flex-wrap gap-2">
            {ladder.map((row) => (
              <label
                key={row.sizeUsd}
                className={cn(
                  "num inline-flex h-10 min-w-16 cursor-pointer items-center justify-center rounded-lg border px-3 text-sm transition-colors has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring",
                  row.sizeUsd === sizeUsd ? "border-primary bg-primary/10 text-foreground" : "text-muted-foreground hover:bg-muted hover:text-foreground",
                )}
              >
                <input
                  type="radio"
                  name={sizeName}
                  value={row.sizeUsd}
                  checked={row.sizeUsd === sizeUsd}
                  onChange={() => setSizeUsd(row.sizeUsd)}
                  className="sr-only"
                />
                <RollingNumber value={formatCompactUsd(row.sizeUsd)} />
              </label>
            ))}
          </div>
        </fieldset>
      )}

      {selected ? (
        <div className="flex flex-col gap-2">
          <p className="text-xs text-muted-foreground">
            Gross to net at <span className="num text-foreground"><RollingNumber value={formatCompactUsd(selected.sizeUsd)} /></span>
            {!isActionable(selected, MIN_ACTIONABLE_NET_PCT) && <span> · below the {MIN_ACTIONABLE_NET_PCT}% net threshold</span>}
          </p>
          <NetWaterfall key={selected.sizeUsd} row={selected} />
        </div>
      ) : (
        <p className="text-sm text-muted-foreground">No sized quotes for this token yet.</p>
      )}

      {ladder.length > 0 && (
        <div className="-mx-4 overflow-x-auto px-4 sm:mx-0 sm:px-0">
          <table className="w-full min-w-[18rem] text-sm">
            <caption className="sr-only">Net edge by trade size for {opportunity.tokenSymbol}</caption>
            <thead>
              <tr className="border-b text-xs text-muted-foreground">
                <th scope="col" className="py-2 pr-2 text-left font-normal">Size</th>
                <th scope="col" className="px-2 py-2 text-right font-normal">Gross</th>
                <th scope="col" className="px-2 py-2 text-right font-normal">Costs</th>
                <th scope="col" className="py-2 pl-2 text-right font-normal">Net</th>
              </tr>
            </thead>
            <tbody>
              {ladder.map((row) => (
                <tr key={row.sizeUsd} className={cn("border-b last:border-b-0", row.sizeUsd === sizeUsd && "bg-raised")}>
                  <th scope="row" className="num py-2 pr-2 text-left font-normal">
                    <RollingNumber value={formatCompactUsd(row.sizeUsd)} />
                  </th>
                  <td className="num px-2 py-2 text-right"><RollingNumber value={formatPct(row.grossPct)} /></td>
                  <td className="num px-2 py-2 text-right text-muted-foreground"><RollingNumber value={formatPct(-(row.entryCostPct + row.exitCostPct))} /></td>
                  <td className={cn("num py-2 pl-2 text-right font-medium", netClass(row.netPct))}><RollingNumber value={formatPct(row.netPct)} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <footer className="flex flex-col gap-3 border-t pt-4 sm:flex-row sm:items-end sm:justify-between">
        <dl className="num grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-xs text-muted-foreground">
          <dt>Reference</dt>
          <dd className="text-foreground">
            {opportunity.referenceSymbol} {formatUsd(opportunity.referencePrice)} at {formatNyTime(opportunity.referenceObservedAt)}
          </dd>
          <dt>Token mid</dt>
          <dd className="text-foreground"><RollingNumber value={formatUsd(opportunity.tokenMidUsd)} /></dd>
          <dt>Computed</dt>
          <dd className="text-foreground">{formatAgo(opportunity.computedAt, now)}</dd>
          <dt>Routers</dt>
          <dd className="text-foreground">{opportunity.routers.length > 0 ? opportunity.routers.join(", ") : "n/a"}</dd>
        </dl>
        <Link
          href={tradeHref(opportunity, sizeUsd)}
          className="inline-flex h-10 items-center justify-center gap-2 rounded-lg bg-primary px-4 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/85 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background focus-visible:outline-none"
        >
          Trade {opportunity.tokenSymbol}
          <ArrowRight aria-hidden className="size-4" />
        </Link>
      </footer>
    </article>
  );
}
