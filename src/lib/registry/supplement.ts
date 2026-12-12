import type { Asset, AssetClass, TokenListing } from "@/lib/domain/types";
import { sortRegistry } from "@/lib/sources/coingecko/registry";
import { nameTokens } from "@/lib/sources/finnhub/name-match";
import { base58Decode } from "@/lib/sources/solana/base58";
import type { MintAuthorities } from "@/lib/sources/solana/mint";

export interface SupplementIssuer {
  tag: string;
  issuerId: string;
  issuerName: string;
  nameSuffix: RegExp;
  tickerSuffix: RegExp | null;
  preIpo: boolean;
  mintProgram: MintProgram | null;
}

export interface MintProgram {
  owner: string;
  discriminator: string;
  offset: number;
}

export const SUPPLEMENT_ISSUERS: readonly SupplementIssuer[] = [
  {
    tag: "backpack",
    issuerId: "backpack-securities-ecosystem",
    issuerName: "Backpack Securities",
    nameSuffix: /\s+-\s+Backpack Securities$/i,
    tickerSuffix: null,
    preIpo: false,
    mintProgram: { owner: "FewRXXTzV2WwigvTQNsVanhEmCM9wzfNvoT1divNtbVH", discriminator: "8fad24ffc0b9dc3e", offset: 40 },
  },
  {
    tag: "xstocks",
    issuerId: "xstocks-ecosystem",
    issuerName: "xStocks",
    nameSuffix: /\s+xStock$/i,
    tickerSuffix: /X$/,
    preIpo: false,
    mintProgram: null,
  },
  {
    tag: "ondo",
    issuerId: "ondo-tokenized-assets",
    issuerName: "Ondo Finance",
    nameSuffix: /\s*\(Ondo Tokenized\)$/i,
    tickerSuffix: /ON$/,
    preIpo: false,
    mintProgram: null,
  },
  {
    tag: "prestocks",
    issuerId: "prestocks-ecosystem",
    issuerName: "PreStocks",
    nameSuffix: /\s+PreStocks$/i,
    tickerSuffix: null,
    preIpo: true,
    mintProgram: null,
  },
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

export interface ProgramAccount {
  owner: string;
  data: Uint8Array;
}

export interface SupplementInput {
  assets: Asset[];
  candidates: Candidate[];
  authorities: Map<string, MintAuthorities>;
  authorityAccounts: Map<string, ProgramAccount>;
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
  warnings: string[];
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

export function sourcedMints(assets: Asset[], issuerId: string): string[] {
  return assets
    .flatMap((asset) => asset.tokens)
    .filter((token) => token.issuerId === issuerId && !token.coinId.startsWith(JUPITER_COIN_PREFIX))
    .map((token) => token.mint);
}

export function issuerFreezeAuthorities(assets: Asset[], issuerId: string, authorities: Map<string, MintAuthorities>): Set<string> {
  const seen = sourcedMints(assets, issuerId).map((mint) => authorities.get(mint)?.freezeAuthority ?? null);
  if (seen.length < MIN_KNOWN_MINTS || seen.includes(null)) return new Set();
  const counts = new Map<string, number>();
  for (const value of seen as string[]) counts.set(value, (counts.get(value) ?? 0) + 1);
  return new Set([...counts].filter(([, count]) => count >= MIN_KNOWN_MINTS).map(([value]) => value));
}

export function issuerCreators(assets: Asset[], issuerId: string, candidates: Candidate[]): Set<string> {
  const byMint = new Map(candidates.map((candidate) => [candidate.mint, candidate.dev]));
  const counts = new Map<string, number>();
  for (const mint of sourcedMints(assets, issuerId)) {
    const dev = byMint.get(mint);
    if (dev) counts.set(dev, (counts.get(dev) ?? 0) + 1);
  }
  return new Set([...counts].filter(([, count]) => count >= MIN_KNOWN_MINTS).map(([dev]) => dev));
}

const NON_ISSUER_OWNERS = new Set([
  "11111111111111111111111111111111",
  "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA",
  "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb",
]);
const DISCRIMINATOR_BYTES = 8;
const hex = (bytes: Uint8Array) => Buffer.from(bytes).toString("hex");

function indexOfBytes(haystack: Uint8Array, needle: Uint8Array): number {
  outer: for (let i = 0; i + needle.length <= haystack.length; i++) {
    for (let j = 0; j < needle.length; j++) if (haystack[i + j] !== needle[j]) continue outer;
    return i;
  }
  return -1;
}

// Anyone can point a new mint's authorities at an issuer's keys, so authorities alone prove nothing. Some issuers give every
// mint its own mint-authority account, owned by their issuance program, that records the mint it controls; only that program
// can write such a record. The layout is learned from the issuer's sourced mints, must agree across all of them, and must equal
// the reviewed record pinned in SUPPLEMENT_ISSUERS.
export function issuerMintProgram(
  assets: Asset[],
  issuerId: string,
  authorities: Map<string, MintAuthorities>,
  accounts: Map<string, ProgramAccount>,
): MintProgram | null {
  const mints = sourcedMints(assets, issuerId);
  if (mints.length < MIN_KNOWN_MINTS) return null;
  const seenAuthorities = new Set<string>();
  let program: MintProgram | null = null;
  for (const mint of mints) {
    const authority = authorities.get(mint)?.mintAuthority ?? null;
    const account = authority ? accounts.get(authority) : undefined;
    if (!authority || !account || seenAuthorities.has(authority) || NON_ISSUER_OWNERS.has(account.owner)) return null;
    seenAuthorities.add(authority);
    const offset = indexOfBytes(account.data, base58Decode(mint));
    if (offset < DISCRIMINATOR_BYTES) return null;
    const found = { owner: account.owner, discriminator: hex(account.data.subarray(0, DISCRIMINATOR_BYTES)), offset };
    if (program && (program.owner !== found.owner || program.discriminator !== found.discriminator || program.offset !== found.offset)) return null;
    program = found;
  }
  return program;
}

type Attestation = "attested" | "bound elsewhere" | "malformed" | "unattested";

function attestation(mint: string, program: MintProgram | null, input: SupplementInput): Attestation {
  const authority = input.authorities.get(mint)?.mintAuthority ?? null;
  const account = authority ? input.authorityAccounts.get(authority) : undefined;
  if (!program || !account || account.owner !== program.owner) return "unattested";
  if (hex(account.data.subarray(0, DISCRIMINATOR_BYTES)) !== program.discriminator) return "unattested";
  if (account.data.length < program.offset + 32) return "malformed";
  const recorded = account.data.subarray(program.offset, program.offset + 32);
  return hex(recorded) === hex(base58Decode(mint)) ? "attested" : "bound elsewhere";
}

function pinnedMintProgram(issuer: SupplementIssuer, input: SupplementInput, warnings: string[]): MintProgram | null {
  if (!issuer.mintProgram) return null;
  const learned = issuerMintProgram(input.assets, issuer.issuerId, input.authorities, input.authorityAccounts);
  const pinned = issuer.mintProgram;
  if (learned && learned.owner === pinned.owner && learned.discriminator === pinned.discriminator && learned.offset === pinned.offset) return pinned;
  warnings.push(`${issuer.issuerName}: sourced mints do not match the reviewed mint program record, so no mint is attested`);
  return null;
}

export function planSupplement(input: SupplementInput): SupplementResult {
  const assets = input.assets.map((asset) => ({ ...asset, tokens: [...asset.tokens] }));
  const byId = new Map(assets.map((asset) => [asset.rwaId, asset]));
  const knownMints = new Set(assets.flatMap((asset) => asset.tokens.map((token) => token.mint)));
  const result: SupplementResult = { assets: [], added: [], proposed: [], rejected: [], needsProfile: [], warnings: [] };

  for (const issuer of SUPPLEMENT_ISSUERS) {
    const freezeAuthorities = issuerFreezeAuthorities(input.assets, issuer.issuerId, input.authorities);
    const creators = issuerCreators(input.assets, issuer.issuerId, input.candidates);
    const program = pinnedMintProgram(issuer, input, result.warnings);
    const candidates = input.candidates
      .filter((candidate) => candidate.tags.includes(issuer.tag))
      .sort((a, b) => (a.mint < b.mint ? -1 : a.mint > b.mint ? 1 : 0));
    for (const candidate of candidates) {
      const symbol = candidate.symbol.toUpperCase();
      const reject = (reason: string) => result.rejected.push({ mint: candidate.mint, symbol, reason });
      if (knownMints.has(candidate.mint)) continue;
      if (freezeAuthorities.size === 0 || (creators.size === 0 && !program)) {
        reject("issuer provenance is not established");
        continue;
      }
      const freeze = input.authorities.get(candidate.mint)?.freezeAuthority ?? null;
      if (!freeze || !freezeAuthorities.has(freeze)) {
        reject("freeze authority differs from the issuer's verified mints");
        continue;
      }
      const attested = attestation(candidate.mint, program, input);
      if (attested === "bound elsewhere") {
        reject("mint authority records a different mint");
        continue;
      }
      if (attested === "malformed") {
        reject("mint authority record is malformed");
        continue;
      }
      if (attested !== "attested") {
        if (!candidate.isVerified) {
          reject("not verified on Jupiter");
          continue;
        }
        if (!candidate.dev || !creators.has(candidate.dev)) {
          reject("not created by a key that created the issuer's verified mints");
          continue;
        }
      }
      const allowed = input.allowlist.get(candidate.mint);
      if (allowed && (allowed.issuerId !== issuer.issuerId || allowed.symbol !== symbol)) {
        reject("does not match its reviewed allowlist entry");
        continue;
      }
      if (issuer.tickerSuffix && !issuer.tickerSuffix.test(symbol)) {
        reject(`symbol lacks the ${issuer.issuerName} suffix`);
        continue;
      }

      const name = candidate.name.replace(issuer.nameSuffix, "").trim();
      const ticker = issuer.tickerSuffix ? symbol.replace(issuer.tickerSuffix, "") : symbol;
      const placement = issuer.preIpo ? placePreIpo(name, input.rwas, byId) : placeListed(ticker, name, input, byId);
      if ("reason" in placement) {
        if (placement.reason === "needs profile") result.needsProfile.push(ticker);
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
      if (attested !== "attested" && !allowed) {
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

function placeListed(ticker: string, name: string, input: SupplementInput, byId: Map<string, Asset>): Placed {
  if (!US_SYMBOL.test(ticker)) return { reason: "symbol is not a US listing" };
  const byTicker = [...byId.values()].filter(
    (asset) => asset.assetClass !== "commodity" && !asset.rwaId.endsWith("-pre-ipo") && (asset.referenceSymbol === ticker || asset.ticker === ticker),
  );
  const existing = byTicker.find((asset) => sameCompany(asset.name, name));
  if (existing) return { asset: existing, placement: "existing" };
  if (byTicker.length > 0) return { reason: `${ticker} belongs to ${byTicker[0].name}` };

  const rwa = input.rwas.find(
    (r) => r.symbol.toUpperCase() === ticker && (r.assetType === "stock" || r.assetType === "etf") && sameCompany(r.name, name),
  );
  if (rwa) {
    return {
      asset: { rwaId: rwa.id, name: rwa.name, ticker, assetClass: rwa.assetType as AssetClass, referenceSymbol: ticker, tokens: [] },
      placement: "rwa",
    };
  }

  const profileName = input.profileNames.get(ticker);
  if (profileName === undefined) return { reason: "needs profile" };
  if (profileName === "") return { reason: `no Finnhub profile for ${ticker}` };
  if (!sameCompany(profileName, name)) return { reason: `Finnhub lists ${ticker} as ${profileName}` };
  return {
    asset: { rwaId: `jup-${slug(name)}`, name, ticker, assetClass: "stock", referenceSymbol: ticker, tokens: [] },
    placement: "new",
  };
}
