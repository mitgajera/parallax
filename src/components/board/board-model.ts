import type { AssetClass, MarketSession, SessionState } from "@/lib/domain/types";
import { formatDuration } from "@/lib/format";
import type { BoardRow } from "@/lib/queries/board";
import { verdictView } from "@/lib/verdict";

export type ClassFilter = "all" | AssetClass;
export type SortKey = "liquidity" | "gap" | "ticker";

export interface BoardFilters {
  assetClass: ClassFilter;
  issuer: string | null;
  query: string;
  sort: SortKey;
}

export const DEFAULT_FILTERS: BoardFilters = { assetClass: "all", issuer: null, query: "", sort: "liquidity" };

export const CLASS_OPTIONS: { value: ClassFilter; label: string }[] = [
  { value: "all", label: "All" },
  { value: "stock", label: "Stocks" },
  { value: "etf", label: "ETFs" },
  { value: "commodity", label: "Gold" },
];

export const SORT_OPTIONS: { value: SortKey; label: string }[] = [
  { value: "liquidity", label: "Liquidity" },
  { value: "gap", label: "Gap size" },
  { value: "ticker", label: "Ticker" },
];

const MAX_QUERY_LENGTH = 64;

function isClassFilter(value: string | null): value is ClassFilter {
  return CLASS_OPTIONS.some((option) => option.value === value);
}

function isSortKey(value: string | null): value is SortKey {
  return SORT_OPTIONS.some((option) => option.value === value);
}

type ParamReader = Pick<URLSearchParams, "get">;

export function paramsFromRecord(record: Record<string, string | string[] | undefined>): ParamReader {
  return {
    get: (key) => {
      const value = record[key];
      return typeof value === "string" ? value : null;
    },
  };
}

export function parseFilters(params: ParamReader, issuers: readonly string[]): BoardFilters {
  const assetClass = params.get("class");
  const issuer = params.get("issuer");
  const sort = params.get("sort");
  return {
    assetClass: isClassFilter(assetClass) ? assetClass : DEFAULT_FILTERS.assetClass,
    issuer: issuer !== null && issuers.includes(issuer) ? issuer : null,
    query: (params.get("q") ?? "").trim().slice(0, MAX_QUERY_LENGTH),
    sort: isSortKey(sort) ? sort : DEFAULT_FILTERS.sort,
  };
}

export function serializeFilters(filters: BoardFilters): string {
  const params = new URLSearchParams();
  if (filters.assetClass !== DEFAULT_FILTERS.assetClass) params.set("class", filters.assetClass);
  if (filters.issuer) params.set("issuer", filters.issuer);
  const query = filters.query.trim();
  if (query) params.set("q", query);
  if (filters.sort !== DEFAULT_FILTERS.sort) params.set("sort", filters.sort);
  return params.toString();
}

export function isFiltered(filters: BoardFilters): boolean {
  return filters.assetClass !== "all" || filters.issuer !== null || filters.query.trim() !== "";
}

export function listIssuers(rows: readonly BoardRow[]): string[] {
  return [...new Set(rows.map((row) => row.issuerName))].sort((a, b) => a.localeCompare(b));
}

function matchesQuery(row: BoardRow, query: string): boolean {
  if (!query) return true;
  return row.ticker.toLowerCase().includes(query) || row.assetName.toLowerCase().includes(query) || row.tokenSymbol.toLowerCase().includes(query);
}

function absGap(row: BoardRow): number {
  return row.gapPct === null ? -1 : Math.abs(row.gapPct);
}

const COMPARATORS: Record<SortKey, (a: BoardRow, b: BoardRow) => number> = {
  liquidity: (a, b) => (b.liquidityUsd ?? -1) - (a.liquidityUsd ?? -1),
  gap: (a, b) => absGap(b) - absGap(a),
  ticker: (a, b) => a.ticker.localeCompare(b.ticker) || a.issuerName.localeCompare(b.issuerName),
};

export function applyFilters(rows: readonly BoardRow[], filters: BoardFilters): BoardRow[] {
  const query = filters.query.trim().toLowerCase();
  return rows
    .filter(
      (row) =>
        (filters.assetClass === "all" || row.assetClass === filters.assetClass) &&
        (filters.issuer === null || row.issuerName === filters.issuer) &&
        matchesQuery(row, query),
    )
    .sort(COMPARATORS[filters.sort]);
}

export function isTradable(row: BoardRow): boolean {
  return verdictView(row).tradable;
}

export function biggestRealGaps(rows: readonly BoardRow[], limit = 5): BoardRow[] {
  return rows.filter(isTradable).sort(COMPARATORS.gap).slice(0, limit);
}

const US_SESSION_PHRASE: Record<Exclude<MarketSession, "open">, string> = {
  pre: "in pre-market",
  post: "in after hours",
  closed: "closed",
};

export function noTradableGapsCopy(equities: SessionState | null, now: number): string {
  if (!equities) return "Market status is unavailable, so no gap is shown as tradable.";
  if (equities.session === "open") return "Every gap below is stale or missing a live reference price.";
  return `The US market is ${US_SESSION_PHRASE[equities.session]}, so stock and ETF gaps below are drift. Opens in ${formatDuration(equities.nextOpenAt - now)}.`;
}
