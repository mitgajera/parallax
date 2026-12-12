import type { AssetClass } from "@/lib/domain/types";
import type { LivePrice } from "@/lib/live-prices/server";
import type { BoardRow } from "@/lib/queries/board";
import { verdictView } from "@/lib/verdict";
import { type AssetGroup, groupMatchesQuery, isTradable, LIQUID_GROUP_USD } from "./board-model";

export type ClassTab = "all" | AssetClass | "watchlist";
export type Ordering = "liquidity" | "gap" | "prem" | "disc" | "ticker";
export type Grouping = "none" | "class" | "dir";
export type Direction = "up" | "down" | null;
export type ColumnKey = "real" | "tok" | "tok24" | "spark" | "iss" | "liq";

export const CLASS_TABS: readonly (readonly [ClassTab, string])[] = [
  ["all", "All"],
  ["stock", "Stocks"],
  ["etf", "ETFs"],
  ["commodity", "Commodities"],
  ["watchlist", "Watchlist"],
];

export const ORDERINGS: readonly (readonly [Ordering, string])[] = [
  ["liquidity", "Liquidity"],
  ["gap", "Widest gap"],
  ["prem", "Most above real"],
  ["disc", "Most below real"],
  ["ticker", "Name"],
];

export const GROUPINGS: readonly (readonly [Grouping, string])[] = [
  ["none", "None"],
  ["class", "Asset class"],
  ["dir", "Direction"],
];

export const COLUMNS: readonly (readonly [ColumnKey, string])[] = [
  ["real", "Real share"],
  ["tok", "Token"],
  ["tok24", "Token 24h"],
  ["spark", "72h chart"],
  ["iss", "Issuers"],
  ["liq", "Liquidity"],
];

export const MIN_GAPS = [0, 0.5, 1, 2] as const;

export interface Company {
  group: AssetGroup;
  rwaId: string;
  name: string;
  ticker: string;
  assetClass: AssetClass;
  image: string | null;
  liquidityUsd: number;
  real: number | null;
  tok: number | null;
  gap: number | null;
  tradable: boolean;
  noGapLabel: string;
  issuers: string[];
}

export function shownGap(row: BoardRow): number | null {
  if (row.gapPct === null || row.verdict === null || row.listedAs || row.driftReason === "implausible_gap") return null;
  return row.gapPct;
}

export function tokenPerShare(row: BoardRow): number | null {
  const gap = shownGap(row);
  return row.referencePrice === null || gap === null ? null : row.referencePrice * (1 + gap / 100);
}

export function noGapLabel(row: BoardRow): string {
  if (row.rwaId.endsWith("-pre-ipo")) return "Pre-IPO";
  if (row.driftReason === "implausible_gap" && !row.listedAs) return "Check";
  return verdictView(row).label;
}

export function toCompany(group: AssetGroup): Company {
  const best = group.best;
  const gap = shownGap(best);
  return {
    group,
    rwaId: group.rwaId,
    name: group.assetName,
    ticker: group.ticker,
    assetClass: group.assetClass,
    image: group.image,
    liquidityUsd: group.liquidityUsd,
    real: best.referencePrice,
    tok: tokenPerShare(best),
    gap,
    tradable: isTradable(best),
    noGapLabel: noGapLabel(best),
    issuers: [...new Set(group.tokens.map((token) => token.issuerName))],
  };
}

export function withLive(row: BoardRow, live: LivePrice | undefined): BoardRow {
  if (!live || live.perShare === null || live.gapPct === null || live.tradable === null || live.referencePrice === null) return row;
  return {
    ...row,
    tokenPriceUsd: live.perShare,
    referencePrice: live.referencePrice,
    gapPct: live.gapPct,
    verdict: live.tradable ? "premium" : "drift",
    driftReason: live.tradable ? null : live.driftReason,
  };
}

// Keeps the server-chosen representative token so a tick never swaps which token a company row shows.
export function liveCompany(company: Company, live: ReadonlyMap<string, LivePrice>): Company {
  const { group } = company;
  if (!group.tokens.some((token) => live.has(token.mint))) return company;
  const tokens = group.tokens.map((token) => withLive(token, live.get(token.mint)));
  return toCompany({ ...group, tokens, best: withLive(group.best, live.get(group.best.mint)), lead: withLive(group.lead, live.get(group.lead.mint)) });
}

export function liveMints(companies: readonly Company[], expanded: ReadonlySet<string>, limit: number): string[] {
  const mints = new Set<string>();
  for (const company of companies) if (expanded.has(company.rwaId)) for (const token of company.group.tokens) mints.add(token.mint);
  for (const company of companies) mints.add(company.group.best.mint);
  return [...mints].slice(0, limit);
}

export interface CompanyFilters {
  tab: ClassTab;
  query: string;
  issuers: ReadonlySet<string>;
  direction: Direction;
  minGap: number;
  tradableOnly: boolean;
  thin: boolean;
  ordering: Ordering;
}

export function inLiquidScope(company: Company, thin: boolean): boolean {
  return thin || company.liquidityUsd >= LIQUID_GROUP_USD;
}

const ORDER: Record<Ordering, (a: Company, b: Company) => number> = {
  liquidity: (a, b) => b.liquidityUsd - a.liquidityUsd,
  gap: (a, b) => Math.abs(b.gap ?? -1) - Math.abs(a.gap ?? -1) || b.liquidityUsd - a.liquidityUsd,
  prem: (a, b) => (b.gap ?? -Infinity) - (a.gap ?? -Infinity) || b.liquidityUsd - a.liquidityUsd,
  disc: (a, b) => (a.gap ?? Infinity) - (b.gap ?? Infinity) || b.liquidityUsd - a.liquidityUsd,
  ticker: (a, b) => a.name.localeCompare(b.name),
};

export function filterCompanies(companies: readonly Company[], filters: CompanyFilters, watchlist: ReadonlySet<string>): Company[] {
  const query = filters.query.trim().toLowerCase();
  return companies
    .filter((company) => {
      if (filters.tab === "watchlist") {
        if (!watchlist.has(company.rwaId)) return false;
      } else {
        if (!inLiquidScope(company, filters.thin)) return false;
        if (filters.tab !== "all" && company.assetClass !== filters.tab) return false;
      }
      if (filters.issuers.size > 0 && !company.issuers.some((issuer) => filters.issuers.has(issuer))) return false;
      if (filters.direction && (company.gap === null || (filters.direction === "up" ? company.gap < 0 : company.gap >= 0))) return false;
      if (filters.minGap > 0 && (company.gap === null || Math.abs(company.gap) < filters.minGap)) return false;
      if (filters.tradableOnly && !company.tradable) return false;
      return groupMatchesQuery(company.group, query);
    })
    .sort(ORDER[filters.ordering]);
}

export function tabCounts(companies: readonly Company[], thin: boolean, watchlist: ReadonlySet<string>): Record<ClassTab, number> {
  const counts: Record<ClassTab, number> = { all: 0, stock: 0, etf: 0, commodity: 0, watchlist: 0 };
  for (const company of companies) {
    if (watchlist.has(company.rwaId)) counts.watchlist++;
    if (!inLiquidScope(company, thin)) continue;
    counts.all++;
    counts[company.assetClass]++;
  }
  return counts;
}

export function issuerCounts(companies: readonly Company[], thin: boolean): [string, number][] {
  const counts = new Map<string, number>();
  for (const company of companies) {
    if (!inLiquidScope(company, thin)) continue;
    for (const issuer of company.issuers) counts.set(issuer, (counts.get(issuer) ?? 0) + 1);
  }
  return [...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
}

const CLASS_HEADS: Record<AssetClass, string> = { stock: "Stocks", etf: "ETFs", commodity: "Commodities" };

export function groupKey(company: Company, grouping: Grouping): string {
  if (grouping === "class") return CLASS_HEADS[company.assetClass];
  if (grouping === "dir") return company.gap === null ? "No reference price" : company.gap >= 0 ? "Token above real ▲" : "Token below real ▼";
  return "";
}

export interface Section {
  key: string;
  companies: Company[];
}

export function sections(companies: readonly Company[], grouping: Grouping): Section[] {
  if (grouping === "none") return [{ key: "", companies: [...companies] }];
  const byKey = new Map<string, Company[]>();
  for (const company of companies) {
    const key = groupKey(company, grouping);
    const list = byKey.get(key);
    if (list) list.push(company);
    else byKey.set(key, [company]);
  }
  return [...byKey].map(([key, list]) => ({ key, companies: list }));
}

export function classLabel(assetClass: AssetClass): string {
  return assetClass === "etf" ? "ETF" : assetClass === "commodity" ? "Commodity" : "Stock";
}
