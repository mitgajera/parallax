"use client";

import { RollingNumber } from "@/components/rolling-number";
import { SearchIcon, Star } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { starToast } from "@/components/toaster";
import { useWatchlist } from "@/components/watchlist";
import type { BoardRow } from "@/lib/queries/board";
import { cn } from "@/lib/utils";
import {
  CLASS_OPTIONS,
  DEFAULT_FILTERS,
  SORT_OPTIONS,
  classCounts,
  filterGroups,
  groupByAsset,
  isFiltered,
  serializeFilters,
  type AssetGroup,
  type BoardFilters,
  type SortKey,
} from "./board-model";
import { MARKET_GRID, MarketRow } from "./market-row";
import { QuickView } from "./quick-view";

const PAGE_SIZE = 25;
const FIELD =
  "h-10 rounded-full border-0 bg-card px-4 text-sm text-foreground shadow-[0_0_0_1px_var(--border)] outline-none transition-shadow hover:shadow-[0_0_0_1px_var(--input)] focus-visible:ring-2 focus-visible:ring-ring";

interface MarketExplorerProps {
  rows: BoardRow[];
  issuers: string[];
  initialFilters: BoardFilters;
}

export function MarketExplorer({ rows, issuers, initialFilters }: MarketExplorerProps) {
  const [filters, setFilters] = useState(initialFilters);
  const [shown, setShown] = useState(PAGE_SIZE);
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(new Set());
  const [quickId, setQuickId] = useState<string | null>(null);
  const [cursor, setCursor] = useState<string | null>(null);
  const watchlist = useWatchlist();
  const router = useRouter();

  const groups = useMemo(() => groupByAsset(rows), [rows]);
  const visible = filterGroups(groups, filters, watchlist.items);
  const counts = classCounts(groups, filters, watchlist.items);
  const page = visible.slice(0, shown);

  function star(group: AssetGroup) {
    const added = !watchlist.items.has(group.rwaId);
    watchlist.toggle(group.rwaId);
    starToast(group.ticker, added, () => watchlist.toggle(group.rwaId));
  }
  const quickGroup = quickId === null ? null : (groups.find((group) => group.rwaId === quickId) ?? null);

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (quickId !== null || event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey) return;
      const target = event.target as HTMLElement | null;
      if (target?.closest("input, textarea, select, [contenteditable=true], [role=dialog]")) return;
      if (page.length === 0) return;
      const index = cursor === null ? -1 : page.findIndex((group) => group.rwaId === cursor);
      const move = (to: number) => {
        const next = page[Math.max(0, Math.min(page.length - 1, to))];
        setCursor(next.rwaId);
        document.querySelector(`[data-row="${CSS.escape(next.rwaId)}"]`)?.scrollIntoView({ block: "nearest", behavior: "smooth" });
      };
      const current = index >= 0 ? page[index] : null;
      if (event.key === "j" || (event.key === "ArrowDown" && cursor !== null)) move(index + 1);
      else if (event.key === "k" || (event.key === "ArrowUp" && cursor !== null)) move(index - 1);
      else if (event.key === "o" && current) setQuickId(current.rwaId);
      else if (event.key === "s" && current) star(current);
      else if (event.key === "x" && current) toggleExpanded(current.rwaId);
      else if (event.key === "Enter" && current && target === document.body) router.push(`/asset/${encodeURIComponent(current.rwaId)}`);
      else if (event.key === "Escape" && cursor !== null) setCursor(null);
      else return;
      event.preventDefault();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  function update(next: Partial<BoardFilters>) {
    const merged = { ...filters, ...next };
    setFilters(merged);
    setShown(PAGE_SIZE);
    const query = serializeFilters(merged);
    window.history.replaceState(null, "", query ? `?${query}` : window.location.pathname);
  }

  function toggleExpanded(id: string) {
    setExpanded((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function clear() {
    update({ assetClass: DEFAULT_FILTERS.assetClass, issuer: null, query: "" });
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center">
        <div role="tablist" aria-label="Asset class" className="-mx-4 flex gap-1 overflow-x-auto px-4 [scrollbar-width:none] sm:mx-0 sm:px-0">
          <div className="flex shrink-0 rounded-full bg-muted p-1">
            {CLASS_OPTIONS.map((option) => {
              const active = filters.assetClass === option.value;
              return (
                <button
                  key={option.value}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => update({ assetClass: option.value })}
                  className={cn(
                    "inline-flex h-8 items-center gap-1.5 rounded-full px-3.5 text-sm whitespace-nowrap transition-[color,background-color,box-shadow] duration-150 outline-none focus-visible:ring-2 focus-visible:ring-ring",
                    active ? "bg-card font-medium text-foreground shadow-[0_1px_2px_rgb(0_0_0/0.08),0_0_0_1px_rgb(0_0_0/0.04)]" : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  {option.value === "watchlist" && <Star aria-hidden className={cn("size-3.5", counts.watchlist > 0 && "fill-amber-400 text-amber-500")} />}
                  {option.label}
                  <span className="num text-xs text-muted-foreground">{counts[option.value]}</span>
                </button>
              );
            })}
          </div>
        </div>

        <label className="relative min-w-0 flex-1">
          <span className="sr-only">Search companies, tickers or issuers</span>
          <SearchIcon aria-hidden className="pointer-events-none absolute top-1/2 left-4 size-4 -translate-y-1/2 text-muted-foreground" />
          <input
            type="search"
            name="q"
            value={filters.query}
            onChange={(event) => update({ query: event.target.value })}
            placeholder="Search Nvidia, TSLA, Ondo…"
            autoComplete="off"
            spellCheck={false}
            maxLength={64}
            className={cn(FIELD, "w-full pl-10 placeholder:text-muted-foreground")}
          />
        </label>

        <div className="flex gap-2">
          <label className="min-w-0 flex-1 lg:flex-none">
            <span className="sr-only">Issuer</span>
            <select value={filters.issuer ?? ""} onChange={(event) => update({ issuer: event.target.value || null })} className={cn(FIELD, "w-full")}>
              <option value="">All issuers</option>
              {issuers.map((issuer) => (
                <option key={issuer} value={issuer}>
                  {issuer}
                </option>
              ))}
            </select>
          </label>
          <label className="min-w-0 flex-1 lg:flex-none">
            <span className="sr-only">Sort by</span>
            <select value={filters.sort} onChange={(event) => update({ sort: event.target.value as SortKey })} className={cn(FIELD, "w-full")}>
              {SORT_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  Sort: {option.label}
                </option>
              ))}
            </select>
          </label>
        </div>
      </div>

      <div className="flex min-h-10 flex-wrap items-center justify-between gap-3">
        <p aria-live="polite" className="text-sm text-muted-foreground">
          <RollingNumber className="text-foreground" value={String(visible.length)} /> {visible.length === 1 ? "company" : "companies"}
          {!filters.includeThin && " with at least $25K liquidity"}
        </p>
        <div className="flex items-center gap-2">
          <KeyHint />
          {isFiltered(filters) && (
            <Button variant="ghost" size="lg" className="h-10 px-4" onClick={clear}>
              Clear filters
            </Button>
          )}
          <button
            type="button"
            role="switch"
            aria-checked={filters.includeThin}
            onClick={() => update({ includeThin: !filters.includeThin })}
            className="inline-flex h-10 items-center gap-2.5 rounded-full px-3 text-sm text-muted-foreground transition-colors outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
          >
            <span
              aria-hidden
              className={cn("relative h-5 w-9 rounded-full transition-colors duration-200", filters.includeThin ? "bg-foreground" : "bg-input")}
            >
              <span
                className={cn(
                  "absolute top-0.5 left-0.5 size-4 rounded-full bg-card shadow-sm transition-transform duration-200 ease-out",
                  filters.includeThin && "translate-x-4",
                )}
              />
            </span>
            Include thin markets
          </button>
        </div>
      </div>

      {visible.length === 0 ? (
        <EmptyMarkets watchlist={filters.assetClass === "watchlist"} onClear={clear} onThin={filters.includeThin ? null : () => update({ includeThin: true })} />
      ) : (
        <div className="panel overflow-hidden p-0">
          <div className={cn(MARKET_GRID, "hidden border-b px-3 py-2.5 text-xs font-medium text-muted-foreground md:grid")}>
            <span />
            <span>Company</span>
            <span className="hidden xl:block">Issuers</span>
            <span className="text-right">Real price</span>
            <span className="text-right">Token price</span>
            <span className="text-right">Best gap</span>
            <span className="hidden text-right xl:block">Liquidity</span>
            <span />
          </div>
          <ul>
            {page.map((group, index) => (
              <MarketRow
                key={group.rwaId}
                group={group}
                index={index % PAGE_SIZE}
                starred={watchlist.items.has(group.rwaId)}
                expanded={expanded.has(group.rwaId)}
                onStar={() => star(group)}
                onExpand={() => toggleExpanded(group.rwaId)}
                onQuickView={() => {
                  setCursor(group.rwaId);
                  setQuickId(group.rwaId);
                }}
                active={cursor === group.rwaId}
              />
            ))}
          </ul>
          {visible.length > shown && (
            <div className="flex flex-col items-center gap-2 border-t px-4 py-4">
              <Button variant="outline" size="lg" className="h-10 px-5" onClick={() => setShown((count) => count + PAGE_SIZE)}>
                Show {Math.min(PAGE_SIZE, visible.length - shown)} more
              </Button>
              <p className="num text-xs text-muted-foreground">
                Showing {shown} of {visible.length}
              </p>
            </div>
          )}
        </div>
      )}

      <QuickView
        group={quickGroup}
        starred={quickGroup !== null && watchlist.items.has(quickGroup.rwaId)}
        onStar={() => quickGroup && star(quickGroup)}
        onClose={() => setQuickId(null)}
      />
    </div>
  );
}

function KeyHint() {
  return (
    <p className="hidden items-center gap-1.5 text-xs text-muted-foreground lg:flex">
      <kbd className="kbd">j</kbd>
      <kbd className="kbd">k</kbd> move
      <kbd className="kbd ml-2">o</kbd> quick view
      <kbd className="kbd ml-2">s</kbd> star
    </p>
  );
}

function EmptyMarkets({ watchlist, onClear, onThin }: { watchlist: boolean; onClear: () => void; onThin: (() => void) | null }) {
  return (
    <div className="panel flex flex-col items-center gap-3 px-4 py-14 text-center">
      {watchlist ? (
        <>
          <span className="inline-flex size-12 items-center justify-center rounded-full bg-muted">
            <Star aria-hidden className="size-5 text-muted-foreground" />
          </span>
          <p className="text-sm font-medium">Your watchlist is empty</p>
          <p className="max-w-sm text-sm text-muted-foreground">Star a company to keep it here. Your list stays in this browser.</p>
          <Button variant="outline" size="lg" className="h-10 px-4" onClick={onClear}>
            Browse all companies
          </Button>
        </>
      ) : (
        <>
          <p className="text-sm font-medium">No companies match</p>
          <p className="text-sm text-muted-foreground">Try another issuer or a shorter search.</p>
          <div className="flex gap-2">
            <Button variant="outline" size="lg" className="h-10 px-4" onClick={onClear}>
              Clear filters
            </Button>
            {onThin && (
              <Button variant="ghost" size="lg" className="h-10 px-4" onClick={onThin}>
                Include thin markets
              </Button>
            )}
          </div>
        </>
      )}
    </div>
  );
}
