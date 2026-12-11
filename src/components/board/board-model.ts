import type { AssetClass, MarketSession, SessionState } from "@/lib/domain/types";
import { formatDuration } from "@/lib/format";
import type { BoardRow } from "@/lib/queries/board";
import { verdictView } from "@/lib/verdict";

export type ClassFilter = "all" | AssetClass | "watchlist";
export type SortKey = "liquidity" | "gap" | "ticker";

export interface BoardFilters {
  assetClass: ClassFilter;
  issuer: string | null;
  query: string;
  sort: SortKey;
  includeThin: boolean;
}

export const DEFAULT_FILTERS: BoardFilters = { assetClass: "all", issuer: null, query: "", sort: "liquidity", includeThin: false };

export const LIQUID_GROUP_USD = 25_000;

export const CLASS_OPTIONS: { value: ClassFilter; label: string }[] = [
  { value: "all", label: "All" },
  { value: "stock", label: "Stocks" },
  { value: "etf", label: "ETFs" },
  { value: "commodity", label: "Metals" },
  { value: "watchlist", label: "Watchlist" },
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
    includeThin: params.get("thin") === "1",
  };
}

export function serializeFilters(filters: BoardFilters): string {
  const params = new URLSearchParams();
  if (filters.assetClass !== DEFAULT_FILTERS.assetClass) params.set("class", filters.assetClass);
  if (filters.issuer) params.set("issuer", filters.issuer);
  const query = filters.query.trim();
  if (query) params.set("q", query);
  if (filters.sort !== DEFAULT_FILTERS.sort) params.set("sort", filters.sort);
  if (filters.includeThin) params.set("thin", "1");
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
  if (filters.assetClass === "watchlist") return [];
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

export interface AssetGroup {
  rwaId: string;
  assetName: string;
  ticker: string;
  assetClass: AssetClass;
  image: string | null;
  tokens: BoardRow[];
  lead: BoardRow;
  best: BoardRow;
  liquidityUsd: number;
}

function bestRow(tokens: BoardRow[]): BoardRow {
  const tradable = tokens.filter(isTradable).sort(COMPARATORS.gap);
  return tradable[0] ?? tokens[0];
}

export function groupByAsset(rows: readonly BoardRow[]): AssetGroup[] {
  const byAsset = new Map<string, BoardRow[]>();
  for (const row of rows) {
    const list = byAsset.get(row.rwaId);
    if (list) list.push(row);
    else byAsset.set(row.rwaId, [row]);
  }
  return [...byAsset.values()].map((list) => {
    const tokens = [...list].sort(COMPARATORS.liquidity);
    const lead = tokens[0];
    return {
      rwaId: lead.rwaId,
      assetName: lead.assetName,
      ticker: lead.ticker,
      assetClass: lead.assetClass,
      image: tokens.find((token) => token.image)?.image ?? null,
      tokens,
      lead,
      best: bestRow(tokens),
      liquidityUsd: tokens.reduce((sum, token) => sum + (token.liquidityUsd ?? 0), 0),
    };
  });
}

export function groupMatchesQuery(group: AssetGroup, query: string): boolean {
  return !query || group.tokens.some((token) => matchesQuery(token, query) || token.issuerName.toLowerCase().includes(query));
}

const GROUP_COMPARATORS: Record<SortKey, (a: AssetGroup, b: AssetGroup) => number> = {
  liquidity: (a, b) => b.liquidityUsd - a.liquidityUsd,
  gap: (a, b) => absGap(b.best) - absGap(a.best) || b.liquidityUsd - a.liquidityUsd,
  ticker: (a, b) => a.ticker.localeCompare(b.ticker),
};

function inScope(group: AssetGroup, filters: BoardFilters, query: string): boolean {
  return (
    (filters.includeThin || group.liquidityUsd >= LIQUID_GROUP_USD) &&
    (filters.issuer === null || group.tokens.some((token) => token.issuerName === filters.issuer)) &&
    groupMatchesQuery(group, query)
  );
}

export function filterGroups(groups: readonly AssetGroup[], filters: BoardFilters, watchlist: ReadonlySet<string>): AssetGroup[] {
  const query = filters.query.trim().toLowerCase();
  return groups
    .filter(
      (group) =>
        (filters.assetClass === "all" ||
          (filters.assetClass === "watchlist" ? watchlist.has(group.rwaId) : group.assetClass === filters.assetClass)) &&
        inScope(group, filters, query),
    )
    .sort(GROUP_COMPARATORS[filters.sort]);
}

export function classCounts(groups: readonly AssetGroup[], filters: BoardFilters, watchlist: ReadonlySet<string>): Record<ClassFilter, number> {
  const query = filters.query.trim().toLowerCase();
  const counts: Record<ClassFilter, number> = { all: 0, stock: 0, etf: 0, commodity: 0, watchlist: 0 };
  for (const group of groups) {
    if (!inScope(group, filters, query)) continue;
    counts.all++;
    counts[group.assetClass]++;
    if (watchlist.has(group.rwaId)) counts.watchlist++;
  }
  return counts;
}
