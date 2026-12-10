"use client";

import { SearchIcon } from "lucide-react";
import { cn } from "@/lib/utils";
import { CLASS_OPTIONS, SORT_OPTIONS, type BoardFilters, type SortKey } from "./board-model";

const FIELD = "h-10 rounded-full border-0 bg-card px-4 text-sm text-foreground shadow-[0_0_0_1px_var(--border)] outline-none transition-shadow focus-visible:ring-2 focus-visible:ring-ring";
const LABEL = "text-xs font-medium text-muted-foreground";

interface BoardFiltersBarProps {
  filters: BoardFilters;
  issuers: readonly string[];
  onChange: (next: Partial<BoardFilters>) => void;
}

export function BoardFiltersBar({ filters, issuers, onChange }: BoardFiltersBarProps) {
  return (
    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-[auto_minmax(0,1fr)_minmax(0,1.5fr)_minmax(0,1fr)] lg:items-end">
      <div className="flex flex-col gap-1 sm:col-span-2 lg:col-span-1">
        <span id="board-class-label" className={LABEL}>
          Asset class
        </span>
        <div role="group" aria-labelledby="board-class-label" className="flex rounded-full bg-muted p-1">
          {CLASS_OPTIONS.map((option) => {
            const active = filters.assetClass === option.value;
            return (
              <button
                key={option.value}
                type="button"
                aria-pressed={active}
                onClick={() => onChange({ assetClass: option.value })}
                className={cn(
                  "h-8 flex-1 rounded-full px-3.5 text-sm transition-[color,background-color,box-shadow] duration-150 outline-none focus-visible:ring-2 focus-visible:ring-ring",
                  active ? "bg-card font-medium text-foreground shadow-[0_1px_2px_rgb(0_0_0/0.08),0_0_0_1px_rgb(0_0_0/0.04)]" : "text-muted-foreground hover:text-foreground",
                )}
              >
                {option.label}
              </button>
            );
          })}
        </div>
      </div>

      <label className="flex flex-col gap-1">
        <span className={LABEL}>Issuer</span>
        <select
          value={filters.issuer ?? ""}
          onChange={(event) => onChange({ issuer: event.target.value || null })}
          className={FIELD}
        >
          <option value="">All issuers</option>
          {issuers.map((issuer) => (
            <option key={issuer} value={issuer}>
              {issuer}
            </option>
          ))}
        </select>
      </label>

      <label className="flex flex-col gap-1">
        <span className={LABEL}>Search</span>
        <span className="relative">
          <SearchIcon aria-hidden className="pointer-events-none absolute top-1/2 left-4 size-4 -translate-y-1/2 text-muted-foreground" />
          <input
            type="search"
            name="q"
            value={filters.query}
            onChange={(event) => onChange({ query: event.target.value })}
            placeholder="Ticker or name, e.g. NVDA…"
            autoComplete="off"
            spellCheck={false}
            maxLength={64}
            className={cn(FIELD, "w-full pl-10 placeholder:text-muted-foreground")}
          />
        </span>
      </label>

      <label className="flex flex-col gap-1">
        <span className={LABEL}>Sort by</span>
        <select value={filters.sort} onChange={(event) => onChange({ sort: event.target.value as SortKey })} className={FIELD}>
          {SORT_OPTIONS.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
      </label>
    </div>
  );
}
