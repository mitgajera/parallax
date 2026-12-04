"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import type { BoardRow } from "@/lib/queries/board";
import { BoardFiltersBar } from "./board-filters";
import { BoardList } from "./board-list";
import { DEFAULT_FILTERS, applyFilters, isFiltered, serializeFilters, type BoardFilters } from "./board-model";
import { BoardTable } from "./board-table";

interface BoardExplorerProps {
  rows: BoardRow[];
  issuers: string[];
  initialFilters: BoardFilters;
  now: number;
}

export function BoardExplorer({ rows, issuers, initialFilters, now }: BoardExplorerProps) {
  const [filters, setFilters] = useState(initialFilters);
  const visible = applyFilters(rows, filters);

  function update(next: Partial<BoardFilters>) {
    const merged = { ...filters, ...next };
    setFilters(merged);
    const query = serializeFilters(merged);
    window.history.replaceState(null, "", query ? `?${query}` : window.location.pathname);
  }

  function clear() {
    update({ assetClass: DEFAULT_FILTERS.assetClass, issuer: DEFAULT_FILTERS.issuer, query: DEFAULT_FILTERS.query });
  }

  return (
    <div className="flex flex-col gap-4">
      <BoardFiltersBar filters={filters} issuers={issuers} onChange={update} />
      <div className="flex min-h-10 items-center justify-between gap-3">
        <p aria-live="polite" className="text-sm text-muted-foreground">
          Showing <span className="num text-foreground">{visible.length}</span> of <span className="num">{rows.length}</span>
        </p>
        {isFiltered(filters) && (
          <Button variant="ghost" size="lg" className="h-10 px-4" onClick={clear}>
            Clear filters
          </Button>
        )}
      </div>
      {visible.length === 0 ? (
        <div className="flex flex-col items-center gap-3 rounded-lg border border-dashed px-4 py-12 text-center">
          <p className="text-sm font-medium">No tokens match these filters</p>
          <p className="text-sm text-muted-foreground">Try another issuer or a shorter search.</p>
          <Button variant="outline" size="lg" className="h-10 px-4" onClick={clear}>
            Clear filters
          </Button>
        </div>
      ) : (
        <>
          <BoardTable rows={visible} now={now} />
          <BoardList rows={visible} />
        </>
      )}
    </div>
  );
}
