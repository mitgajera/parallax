import type { Asset, AssetClass, TokenListing } from "@/lib/domain/types";
import type { CoinGeckoClient, Issuer, RwaDetail, RwaListItem } from "./client";

export const ASSET_CLASSES: readonly AssetClass[] = ["stock", "etf", "commodity"];

export const PRE_IPO_ISSUER_IDS: ReadonlySet<string> = new Set([
  "republic-tokenized-pre-ipo-assets",
  "tessera-tokenized-pre-ipo-assets",
  "prestocks-ecosystem",
  "openstock-ecosystem",
]);

const METAL_REFERENCE: Record<string, string> = { gold: "XAU", silver: "XAG" };

const SOLANA_MINT = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
const MAX_CANDIDATES_PER_COIN = 4;

export function isSolanaMint(value: string | null | undefined): value is string {
  return typeof value === "string" && SOLANA_MINT.test(value);
}

export interface RegistryReport {
  assets: Asset[];
  rwaFetches: number;
  discoveredSolanaCoins: number;
  unlinkedSolanaCoins: Array<{ coinId: string; name: string; issuerId: string }>;
  invalidMints: Array<{ rwaId: string; coinId: string; value: string }>;
  failedRwaIds: string[];
}

export interface DiscoveredCoin {
  coinId: string;
  symbol: string;
  name: string;
  issuerId: string;
}

function normalizeName(name: string): string {
  return name
    .toLowerCase()
    .replace(/\(.*?\)/g, " ")
    .replace(/ - [a-z] shares\b/g, " ")
    .replace(/\b(xstock|prestocks|tokenized|wrapped|inc|corp|corporation|co|ltd|plc|the|class [a-c])\b/g, " ")
    .replace(/[^a-z0-9]/g, "");
}

const isPreIpoName = (name: string) => /pre-?ipo|prestocks/i.test(name);

function symbolVariants(symbol: string): string[] {
  const s = symbol.toLowerCase();
  return [...new Set([s, s.replace(/x$/, ""), s.replace(/on$/, "")])].filter(Boolean);
}

function groupBy<T>(items: T[], key: (item: T) => string): Map<string, T[]> {
  const map = new Map<string, T[]>();
  for (const item of items) {
    const k = key(item);
    if (!k) continue;
    const list = map.get(k);
    if (list) list.push(item);
    else map.set(k, [item]);
  }
  return map;
}

export interface RwaIndex {
  byId: Map<string, RwaListItem>;
  bySymbol: Map<string, RwaListItem[]>;
  byName: Map<string, RwaListItem[]>;
  commodities: Array<{ rwa: RwaListItem; pattern: RegExp }>;
}

const escapeRegExp = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

export function indexRwas(rwas: RwaListItem[]): RwaIndex {
  return {
    byId: new Map(rwas.map((r) => [r.id, r])),
    bySymbol: groupBy(rwas, (r) => r.symbol.toLowerCase()),
    byName: groupBy(rwas, (r) => normalizeName(r.name)),
    commodities: rwas
      .filter((r) => r.asset_type === "commodity")
      .map((rwa) => ({ rwa, pattern: new RegExp(`\\b${escapeRegExp(rwa.name.toLowerCase())}\\b`) })),
  };
}

export function rankCandidates(coin: DiscoveredCoin, index: RwaIndex): string[] {
  const scores = new Map<string, number>();
  const add = (rwa: RwaListItem, points: number) => scores.set(rwa.id, (scores.get(rwa.id) ?? 0) + points);
  const coinPreIpo = isPreIpoName(coin.name) || PRE_IPO_ISSUER_IDS.has(coin.issuerId);

  for (const variant of symbolVariants(coin.symbol)) for (const rwa of index.bySymbol.get(variant) ?? []) add(rwa, 2);
  for (const rwa of index.byName.get(normalizeName(coin.name)) ?? []) add(rwa, 3);
  const coinName = coin.name.toLowerCase();
  for (const { rwa, pattern } of index.commodities) if (pattern.test(coinName)) add(rwa, 1);
  for (const [id, score] of scores) {
    const rwa = index.byId.get(id);
    if (rwa && isPreIpoName(rwa.name) === coinPreIpo) scores.set(id, score + 0.5);
  }

  return [...scores.entries()]
    .sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0))
    .slice(0, MAX_CANDIDATES_PER_COIN)
    .map(([id]) => id);
}

function discoverSolanaCoins(issuers: Issuer[]): Map<string, DiscoveredCoin> {
  const coins = new Map<string, DiscoveredCoin>();
  for (const issuer of issuers) {
    for (const token of issuer.tokens) {
      if (!isSolanaMint(token.platforms.solana)) continue;
      coins.set(token.id, { coinId: token.id, symbol: token.symbol, name: token.name, issuerId: issuer.id });
    }
  }
  return coins;
}

function referenceSymbolFor(rwa: RwaListItem, assetClass: AssetClass, tokens: TokenListing[]): string | null {
  const onlyPreIpo = tokens.every((t) => t.issuerId !== null && PRE_IPO_ISSUER_IDS.has(t.issuerId));
  if (onlyPreIpo || isPreIpoName(rwa.name)) return null;
  if (assetClass === "commodity") return METAL_REFERENCE[rwa.id] ?? null;
  return rwa.symbol.toUpperCase();
}

function compareStrings(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

export function sortRegistry(assets: Asset[]): Asset[] {
  return assets
    .map((asset) => ({
      ...asset,
      tokens: [...asset.tokens].sort((a, b) => compareStrings(a.issuerName, b.issuerName) || compareStrings(a.mint, b.mint)),
    }))
    .sort((a, b) => compareStrings(a.assetClass, b.assetClass) || compareStrings(a.rwaId, b.rwaId));
}

export function assetFromRwa(
  rwa: RwaListItem,
  detail: RwaDetail,
  issuerNames: Map<string, string>,
  invalidMints: RegistryReport["invalidMints"] = [],
): Asset | null {
  const assetClass = rwa.asset_type as AssetClass;
  if (!ASSET_CLASSES.includes(assetClass)) return null;
  const byMint = new Map<string, TokenListing>();
  for (const token of detail.tokens) {
    const value = token.platforms.solana;
    if (value === undefined || value === null || value === "") continue;
    if (!isSolanaMint(value)) {
      invalidMints.push({ rwaId: rwa.id, coinId: token.id, value });
      continue;
    }
    const issuerId = token.issuer_details?.id ?? null;
    const issuerName = token.issuer_details?.name ?? (issuerId ? issuerNames.get(issuerId) : undefined) ?? "Unknown issuer";
    if (!byMint.has(value)) {
      byMint.set(value, { coinId: token.id, symbol: token.symbol.toUpperCase(), issuerId, issuerName, mint: value });
    }
  }
  const tokens = [...byMint.values()];
  if (tokens.length === 0) return null;
  return {
    rwaId: rwa.id,
    name: rwa.name,
    ticker: rwa.symbol.toUpperCase(),
    assetClass,
    referenceSymbol: referenceSymbolFor(rwa, assetClass, tokens),
    tokens,
  };
}

export async function buildRegistryWithReport(client: CoinGeckoClient): Promise<RegistryReport> {
  const lists = await Promise.all(ASSET_CLASSES.map((assetClass) => client.listRwas(assetClass)));
  const rwas = lists.flat().filter((r) => ASSET_CLASSES.includes(r.asset_type as AssetClass));
  const index = indexRwas(rwas);

  const issuerList = await client.listIssuers();
  const issuerNames = new Map(issuerList.map((i) => [i.id, i.name]));
  const issuers = await Promise.all(issuerList.map((i) => client.getIssuer(i.id)));
  const discovered = discoverSolanaCoins(issuers);

  const candidates = new Map<string, string[]>();
  for (const coin of discovered.values()) candidates.set(coin.coinId, rankCandidates(coin, index));

  const details = new Map<string, RwaDetail>();
  const resolved = new Set<string>();
  const failed = new Set<string>();
  const store = (id: string, detail: RwaDetail) => {
    details.set(id, detail);
    failed.delete(id);
    for (const token of detail.tokens) if (isSolanaMint(token.platforms.solana)) resolved.add(token.id);
  };

  for (let round = 0; round < MAX_CANDIDATES_PER_COIN; round++) {
    const toFetch = new Set<string>();
    for (const [coinId, ranked] of candidates) {
      if (resolved.has(coinId)) continue;
      const next = ranked.find((id) => !details.has(id) && !failed.has(id));
      if (next) toFetch.add(next);
    }
    if (toFetch.size === 0) break;
    const ids = [...toFetch].sort(compareStrings);
    const settled = await Promise.allSettled(ids.map((id) => client.getRwa(id)));
    settled.forEach((result, i) => {
      if (result.status === "fulfilled") store(ids[i], result.value);
      else failed.add(ids[i]);
    });
  }

  for (const id of [...failed].sort(compareStrings)) {
    const detail = await client.getRwa(id).catch(() => null);
    if (detail) store(id, detail);
  }

  const invalidMints: RegistryReport["invalidMints"] = [];
  const assets: Asset[] = [];
  for (const [id, detail] of details) {
    const rwa = index.byId.get(id);
    if (!rwa) continue;
    const asset = assetFromRwa(rwa, detail, issuerNames, invalidMints);
    if (asset) assets.push(asset);
  }

  const unlinkedSolanaCoins = [...discovered.values()]
    .filter((coin) => !resolved.has(coin.coinId))
    .map(({ coinId, name, issuerId }) => ({ coinId, name, issuerId }))
    .sort((a, b) => compareStrings(a.coinId, b.coinId));

  return {
    assets: sortRegistry(assets),
    rwaFetches: details.size,
    discoveredSolanaCoins: discovered.size,
    unlinkedSolanaCoins,
    invalidMints,
    failedRwaIds: [...failed].sort(compareStrings),
  };
}

export async function buildRegistry(client: CoinGeckoClient): Promise<Asset[]> {
  return (await buildRegistryWithReport(client)).assets;
}

export type ReferenceOverrides = Record<string, { referenceSymbol: string | null; listedAs?: string; reason: string }>;

export function applyReferenceOverrides(assets: Asset[], overrides: ReferenceOverrides): Asset[] {
  return assets.map((asset) => {
    const override = overrides[asset.rwaId];
    return override ? { ...asset, referenceSymbol: override.referenceSymbol } : asset;
  });
}
