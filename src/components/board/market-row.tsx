"use client";

import { RollingNumber } from "@/components/rolling-number";
import { ArrowUpRight, ChevronDown, Eye, PanelBottomOpen, Star } from "lucide-react";
import Link from "next/link";
import { FlashValue } from "@/components/flash-value";
import { TokenLogo } from "@/components/token-logo";
import { formatCompactUsd, formatUsd } from "@/lib/format";
import { cn } from "@/lib/utils";
import { verdictView } from "@/lib/verdict";
import type { AssetGroup } from "./board-model";
import { GapReadout } from "./gap-readout";
import { SWIPE_THRESHOLD, useSwipeRight } from "./use-swipe";

export const MARKET_GRID =
  "grid grid-cols-[2.5rem_minmax(0,1fr)_auto_2.5rem] items-center gap-x-1.5 sm:gap-x-2 md:grid-cols-[2.5rem_minmax(0,1.6fr)_7rem_7rem_8.5rem_5rem] xl:grid-cols-[2.5rem_minmax(0,1.6fr)_6rem_7rem_7rem_8.5rem_6rem_5rem]";

const ICON_BUTTON =
  "relative z-10 inline-flex size-10 items-center justify-center rounded-full text-muted-foreground transition-[color,background-color,transform] duration-150 outline-none hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring active:scale-90";

interface MarketRowProps {
  group: AssetGroup;
  starred: boolean;
  expanded: boolean;
  onStar: () => void;
  onExpand: () => void;
  onQuickView: () => void;
  active: boolean;
  index: number;
}

export function MarketRow({ group, starred, expanded, onStar, onExpand, onQuickView, active, index }: MarketRowProps) {
  const { lead, best } = group;
  const view = verdictView(best);
  const panelId = `tokens-${group.rwaId}`;
  const swipe = useSwipeRight(onStar);
  const armed = swipe.offset >= SWIPE_THRESHOLD;

  return (
    <li data-row={group.rwaId} className="rise-in scroll-mt-24 scroll-mb-24 border-b last:border-b-0" style={{ animationDelay: `${Math.min(index, 12) * 18}ms` }}>
      <div className="relative overflow-hidden">
      {swipe.offset > 0 && (
        <span
          aria-hidden
          className={cn("absolute inset-y-0 left-0 flex w-full items-center pl-5 transition-colors duration-150", armed ? "bg-amber-400 text-white" : "bg-amber-100 text-amber-600")}
        >
          <Star className={cn("size-5 transition-transform duration-150", armed && "scale-125 fill-current")} />
        </span>
      )}
      <div
        {...swipe.handlers}
        style={swipe.offset > 0 ? { transform: `translateX(${swipe.offset}px)` } : undefined}
        className={cn(
          MARKET_GRID,
          "group relative touch-pan-y bg-card px-2 py-2.5 transition-[background-color,transform] duration-150 hover:bg-raised sm:px-3",
          swipe.offset > 0 && "duration-0",
          expanded && "bg-raised",
          active && "bg-raised shadow-[inset_3px_0_0_var(--foreground)]",
        )}
      >
        <button
          type="button"
          onClick={onStar}
          aria-pressed={starred}
          aria-label={starred ? `Remove ${group.ticker} from watchlist` : `Add ${group.ticker} to watchlist`}
          className={cn(ICON_BUTTON, starred && "text-amber-500 hover:text-amber-600")}
        >
          <Star key={String(starred)} aria-hidden className={cn("size-4", starred && "pop fill-current")} />
        </button>

        <Link
          href={`/asset/${encodeURIComponent(group.rwaId)}`}
          className="flex min-w-0 items-center gap-3 rounded-lg outline-none after:absolute after:inset-0 focus-visible:after:rounded-lg focus-visible:after:ring-2 focus-visible:after:ring-ring focus-visible:after:ring-inset"
        >
          <TokenLogo src={group.image} ticker={group.ticker} size={36} className="transition-transform duration-200 group-hover:scale-105" />
          <span className="flex min-w-0 flex-col gap-0.5">
            <span className="flex items-baseline gap-2">
              <span className="truncate font-semibold tracking-tight">{group.assetName}</span>
              <span className="num hidden shrink-0 text-xs text-muted-foreground sm:inline">{group.ticker}</span>
            </span>
            <span className="truncate text-xs text-muted-foreground">
              <span className="num sm:hidden">{group.ticker} · </span>
              {group.tokens.length === 1 ? lead.issuerName : `${group.tokens.length} tokens`}
              <span className="md:hidden"> · {formatCompactUsd(group.liquidityUsd)}</span>
            </span>
          </span>
        </Link>

        <span className="hidden xl:flex xl:-space-x-1.5" aria-hidden>
          {group.tokens.slice(0, 4).map((token) => (
            <TokenLogo key={token.mint} src={token.image} ticker={token.tokenSymbol} size={22} className="ring-2 ring-card" />
          ))}
        </span>

        <span className="num hidden text-right text-sm md:block">
          {lead.referencePrice === null ? <span className="text-xs text-muted-foreground">No reference</span> : formatUsd(lead.referencePrice)}
        </span>
        <span className="num hidden text-right text-sm text-muted-foreground md:block"><RollingNumber value={formatUsd(lead.tokenPriceUsd)} /></span>

        <span className="text-right">
          <FlashValue value={best.gapPct} className="inline-block p-0.5">
            <GapReadout gapPct={best.gapPct} view={view} />
          </FlashValue>
        </span>

        <span className="num hidden text-right text-sm text-muted-foreground xl:block"><RollingNumber value={formatCompactUsd(group.liquidityUsd)} /></span>

        <span className="flex items-center justify-end">
          <button
            type="button"
            onClick={onQuickView}
            aria-label={`Quick view ${group.ticker}`}
            title="Quick view (o)"
            className={cn(ICON_BUTTON, "hidden opacity-0 group-hover:opacity-100 focus-visible:opacity-100 md:inline-flex", active && "opacity-100")}
          >
            <Eye aria-hidden className="size-4" />
          </button>
          <button type="button" onClick={onQuickView} aria-label={`Open ${group.ticker} details`} className={cn(ICON_BUTTON, "md:hidden")}>
            <PanelBottomOpen aria-hidden className="size-4" />
          </button>
          <button
            type="button"
            onClick={onExpand}
            aria-expanded={expanded}
            aria-controls={panelId}
            aria-label={expanded ? `Hide ${group.ticker} tokens` : `Show all ${group.tokens.length} ${group.ticker} tokens`}
            className={cn(ICON_BUTTON, "hidden md:inline-flex")}
          >
            <ChevronDown aria-hidden className={cn("size-4 transition-transform duration-200", expanded && "rotate-180")} />
          </button>
        </span>
      </div>
      </div>

      <div
        id={panelId}
        className={cn(
          "grid transition-[grid-template-rows,opacity] duration-200 ease-out motion-reduce:transition-none",
          expanded ? "grid-rows-[1fr] opacity-100" : "grid-rows-[0fr] opacity-0",
        )}
      >
        <div className="overflow-hidden" inert={!expanded}>
          <ul className="flex flex-col gap-1 bg-raised px-2 pb-3 sm:px-3 md:pl-14">
            {group.tokens.map((token) => {
              const tokenView = verdictView(token);
              return (
                <li key={token.mint} className="flex items-center gap-3 rounded-xl bg-card px-3 py-2 shadow-[0_0_0_1px_var(--border)]">
                  <TokenLogo src={token.image} ticker={token.tokenSymbol} size={28} />
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span className="truncate text-sm font-medium">{token.tokenSymbol}</span>
                    <span className="truncate text-xs text-muted-foreground">
                      {token.issuerName} · {token.liquidityUsd === null ? "liquidity unknown" : `${formatCompactUsd(token.liquidityUsd)} liquidity`}
                    </span>
                  </span>
                  <span className="num hidden text-sm sm:block"><RollingNumber value={formatUsd(token.tokenPriceUsd)} /></span>
                  <GapReadout gapPct={token.gapPct} view={tokenView} />
                  <Link
                    href={`/trade/${token.mint}`}
                    className="inline-flex h-9 items-center gap-1 rounded-full px-3 text-xs font-medium text-foreground shadow-[0_0_0_1px_var(--border)] transition-colors outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    Trade
                    <ArrowUpRight aria-hidden className="size-3.5" />
                  </Link>
                </li>
              );
            })}
          </ul>
        </div>
      </div>
    </li>
  );
}
