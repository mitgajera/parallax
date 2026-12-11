import type { Asset, AssetClass, TokenListing } from "@/lib/domain/types";
import { sortRegistry } from "@/lib/sources/coingecko/registry";
import { nameTokens } from "@/lib/sources/finnhub/name-match";
import type { MintAuthorities } from "@/lib/sources/solana/mint";

export interface SupplementIssuer {
  tag: string;
  issuerId: string;
  issuerName: string;
  nameSuffix: RegExp;
  preIpo: boolean;
}

export const SUPPLEMENT_ISSUERS: readonly SupplementIssuer[] = [
  {
    tag: "backpack",
    issuerId: "backpack-securities-ecosystem",
    issuerName: "Backpack Securities",
    nameSuffix: /\s+-\s+Backpack Securities$/i,
    preIpo: false,
  },
  { tag: "prestocks", issuerId: "prestocks-ecosystem", issuerName: "PreStocks", nameSuffix: /\s+PreStocks$/i, preIpo: true },
];

export const MIN_KNOWN_MINTS = 3;
export const JUPITER_COIN_PREFIX = "jupiter:";
const US_SYMBOL = /^[A-Z]{1,5}(\.[ABC])?$/;

export interface Candidate {
  mint: string;
  symbol: string;
  name: string;
  tags: string[];
  isVerified: boolean;
  dev: string | null;
}

export interface RwaRef {
  id: string;
  symbol: string;
  name: string;
  assetType: string;
}

export interface AllowEntry {
  issuerId: string;
  symbol: string;
}

export interface SupplementInput {
  assets: Asset[];
  candidates: Candidate[];
  authorities: Map<string, MintAuthorities>;
  rwas: RwaRef[];
  profileNames: Map<string, string>;
  allowlist: Map<string, AllowEntry>;
}

export type Placement = "existing" | "rwa" | "new";

export interface Proposal {
  mint: string;
  symbol: string;
  issuerId: string;
  rwaId: string;
  name: string;
  placement: Placement;
}

export interface SupplementResult {
  assets: Asset[];
  added: Proposal[];
  proposed: Proposal[];
  rejected: Array<{ mint: string; symbol: string; reason: string }>;
  needsProfile: string[];
}

const stripPreIpo = (name: string) => name.replace(/\(?\s*pre-?ipo\s*\)?/gi, " ").trim();
const slug = (name: string) =>
  name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");

export function sameCompany(a: string, b: string): boolean {
  const x = nameTokens(stripPreIpo(a));
  const y = nameTokens(stripPreIpo(b));
  if (x.length === 0 || y.length === 0) return false;
  if (x.join("") === y.join("")) return true;
  const [short, long] = x.length <= y.length ? [x, y] : [y, x];
  if (short.length === 1) return short[0] === long[0];
  return short.every((token) => long.includes(token));
}

const sameNameExactly = (a: string, b: string) => nameTokens(stripPreIpo(a)).join("") === nameTokens(stripPreIpo(b)).join("");

function sourcedMints(assets: Asset[], issuerId: string): string[] {
  return assets
    .flatMap((asset) => asset.tokens)
    .filter((token) => token.issuerId === issuerId && !token.coinId.startsWith(JUPITER_COIN_PREFIX))
    .map((token) => token.mint);
}

export function issuerFreezeAuthority(assets: Asset[], issuerId: string, authorities: Map<string, MintAuthorities>): string | null {
  const seen = sourcedMints(assets, issuerId).map((mint) => authorities.get(mint)?.freezeAuthority ?? null);
  const known = seen.filter((value): value is string => value !== null);
  if (known.length < MIN_KNOWN_MINTS || known.length !== seen.length) return null;
  return known.every((value) => value === known[0]) ? known[0] : null;
}

export function issuerCreators(assets: Asset[], issuerId: string, candidates: Candidate[]): Set<string> {
  const byMint = new Map(candidates.map((candidate) => [candidate.mint, candidate.dev]));
  const devs = sourcedMints(assets, issuerId)
    .map((mint) => byMint.get(mint) ?? null)
    .filter((dev): dev is string => dev !== null);
  return devs.length >= MIN_KNOWN_MINTS ? new Set(devs) : new Set();
}

export function planSupplement(input: SupplementInput): SupplementResult {
  const assets = input.assets.map((asset) => ({ ...asset, tokens: [...asset.tokens] }));
  const byId = new Map(assets.map((asset) => [asset.rwaId, asset]));
  const knownMints = new Set(assets.flatMap((asset) => asset.tokens.map((token) => token.mint)));
  const result: SupplementResult = { assets: [], added: [], proposed: [], rejected: [], needsProfile: [] };

  for (const issuer of SUPPLEMENT_ISSUERS) {
    const authority = issuerFreezeAuthority(input.assets, issuer.issuerId, input.authorities);
    const creators = issuerCreators(input.assets, issuer.issuerId, input.candidates);
    const candidates = input.candidates
      .filter((candidate) => candidate.tags.includes(issuer.tag))
      .sort((a, b) => (a.mint < b.mint ? -1 : a.mint > b.mint ? 1 : 0));
    for (const candidate of candidates) {
      const symbol = candidate.symbol.toUpperCase();
      const reject = (reason: string) => result.rejected.push({ mint: candidate.mint, symbol, reason });
      if (knownMints.has(candidate.mint)) continue;
      if (!authority || creators.size === 0) {
        reject("issuer provenance is not established");
        continue;
      }
      if (!candidate.isVerified) {
        reject("not verified on Jupiter");
        continue;
      }
      if (!candidate.dev || !creators.has(candidate.dev)) {
        reject("not created by a key that created the issuer's verified mints");
        continue;
      }
      if (input.authorities.get(candidate.mint)?.freezeAuthority !== authority) {
        reject("freeze authority differs from the issuer's verified mints");
        continue;
      }
      const allowed = input.allowlist.get(candidate.mint);
      if (allowed && (allowed.issuerId !== issuer.issuerId || allowed.symbol !== symbol)) {
        reject("does not match its reviewed allowlist entry");
        continue;
      }

      const name = candidate.name.replace(issuer.nameSuffix, "").trim();
      const placement = issuer.preIpo ? placePreIpo(name, input.rwas, byId) : placeListed(symbol, name, input, byId);
      if ("reason" in placement) {
        if (placement.reason === "needs profile") result.needsProfile.push(symbol);
        reject(placement.reason);
        continue;
      }
      const target = byId.get(placement.asset.rwaId) ?? placement.asset;
      if (placement.placement === "new" && byId.has(target.rwaId) && target.ticker !== placement.asset.ticker) {
        reject(`${target.rwaId} already names a different company`);
        continue;
      }
      if (target.tokens.some((token) => token.issuerId === issuer.issuerId)) {
        reject(`${target.rwaId} already has a ${issuer.issuerName} token`);
        continue;
      }

      const proposal: Proposal = { mint: candidate.mint, symbol, issuerId: issuer.issuerId, rwaId: target.rwaId, name, placement: placement.placement };
      if (!allowed) {
        result.proposed.push(proposal);
        continue;
      }
      if (!byId.has(target.rwaId)) {
        assets.push(target);
        byId.set(target.rwaId, target);
      }
      const token: TokenListing = {
        coinId: `${JUPITER_COIN_PREFIX}${candidate.mint}`,
        symbol,
        issuerId: issuer.issuerId,
        issuerName: issuer.issuerName,
        mint: candidate.mint,
      };
      target.tokens.push(token);
      knownMints.add(candidate.mint);
      result.added.push(proposal);
    }
  }

  result.assets = sortRegistry(assets.filter((asset) => asset.tokens.length > 0));
  return result;
}

type Placed = { asset: Asset; placement: Placement } | { reason: string };

function placePreIpo(name: string, rwas: RwaRef[], byId: Map<string, Asset>): Placed {
  const existing = [...byId.values()].find((asset) => asset.rwaId.endsWith("-pre-ipo") && sameNameExactly(asset.name, name));
  if (existing) return { asset: existing, placement: "existing" };
  const rwa = rwas.find((r) => r.id.endsWith("-pre-ipo") && r.assetType === "stock" && sameNameExactly(r.name, name));
  if (rwa) {
    return {
      asset: { rwaId: rwa.id, name: rwa.name, ticker: rwa.symbol.toUpperCase(), assetClass: "stock", referenceSymbol: null, tokens: [] },
      placement: "rwa",
    };
  }
  const id = `jup-${slug(name)}-pre-ipo`;
  return {
    asset: { rwaId: id, name: `${name} (Pre-IPO)`, ticker: slug(name).toUpperCase().replace(/-/g, ""), assetClass: "stock", referenceSymbol: null, tokens: [] },
    placement: "new",
  };
}

function placeListed(symbol: string, name: string, input: SupplementInput, byId: Map<string, Asset>): Placed {
  if (!US_SYMBOL.test(symbol)) return { reason: "symbol is not a US listing" };
  const bySymbol = [...byId.values()].filter(
    (asset) => asset.assetClass !== "commodity" && !asset.rwaId.endsWith("-pre-ipo") && (asset.referenceSymbol === symbol || asset.ticker === symbol),
  );
  const existing = bySymbol.find((asset) => sameCompany(asset.name, name));
  if (existing) return { asset: existing, placement: "existing" };
  if (bySymbol.length > 0) return { reason: `${symbol} belongs to ${bySymbol[0].name}` };

  const rwa = input.rwas.find(
    (r) => r.symbol.toUpperCase() === symbol && (r.assetType === "stock" || r.assetType === "etf") && sameCompany(r.name, name),
  );
  if (rwa) {
    return {
      asset: { rwaId: rwa.id, name: rwa.name, ticker: symbol, assetClass: rwa.assetType as AssetClass, referenceSymbol: symbol, tokens: [] },
      placement: "rwa",
    };
  }

  const profileName = input.profileNames.get(symbol);
  if (profileName === undefined) return { reason: "needs profile" };
  if (profileName === "") return { reason: `no Finnhub profile for ${symbol}` };
  if (!sameCompany(profileName, name)) return { reason: `Finnhub lists ${symbol} as ${profileName}` };
  return {
    asset: { rwaId: `jup-${slug(name)}`, name, ticker: symbol, assetClass: "stock", referenceSymbol: symbol, tokens: [] },
    placement: "new",
  };
}
