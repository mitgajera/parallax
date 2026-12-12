import type { Asset, AssetClass, TokenListing } from "@/lib/domain/types";
import { sortRegistry } from "@/lib/sources/coingecko/registry";
import { nameTokens } from "@/lib/sources/finnhub/name-match";
import { base58Decode } from "@/lib/sources/solana/base58";
import type { MintAuthorities } from "@/lib/sources/solana/mint";
import type { Creation } from "@/lib/sources/helius/creation";

export interface SupplementIssuer {
  tag: string;
  issuerId: string;
  issuerName: string;
  nameAffix: RegExp;
  tickerSuffix: RegExp | null;
  preIpo: boolean;
  mintProgram: MintProgram | null;
  metadataAuthorities: readonly string[];
  creatorKeys: readonly string[];
  perMintAuthorities: boolean;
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
    nameAffix: /\s+-\s+Backpack Securities$/i,
    tickerSuffix: null,
    preIpo: false,
    mintProgram: { owner: "FewRXXTzV2WwigvTQNsVanhEmCM9wzfNvoT1divNtbVH", discriminator: "8fad24ffc0b9dc3e", offset: 40 },
    metadataAuthorities: [],
    creatorKeys: [],
    perMintAuthorities: false,
  },
  {
    tag: "xstocks",
    issuerId: "xstocks-ecosystem",
    issuerName: "xStocks",
    nameAffix: /\s+xStock$/i,
    tickerSuffix: /X$/,
    preIpo: false,
    mintProgram: null,
    metadataAuthorities: ["5aMNNLQJwAEeoemTEMkv5NVjqKwvvefRYCQ5Z67HFvEq"],
    creatorKeys: ["S7vYFFWH6BjJyEsdrPQpqpYTqLTrPRK6KW3VwsJuRaS"],
    perMintAuthorities: false,
  },
  {
    tag: "ondo",
    issuerId: "ondo-tokenized-assets",
    issuerName: "Ondo Finance",
    nameAffix: /\s*\(Ondo Tokenized\)$/i,
    tickerSuffix: /ON$/,
    preIpo: false,
    mintProgram: null,
    metadataAuthorities: ["9foMHsSDq7nMg4WPusSz9eY7tyxyukqborA8GyU5cUxD", "9ECeczLtFZDYE3NX6G7uNw5BUGjoJAu1kFyEihA5hMaM"],
    creatorKeys: ["5rVh1foayevdHJvhkN587nZFxJajPD4A9AWZd4pwBGKu", "DCcQfTfcx1TQVauVjTN2nLwdpbNT61rjMxevgWPjvD7P"],
    perMintAuthorities: false,
  },
  {
    tag: "prestocks",
    issuerId: "prestocks-ecosystem",
    issuerName: "PreStocks",
    nameAffix: /\s+PreStocks$/i,
    tickerSuffix: null,
    preIpo: true,
    mintProgram: null,
    metadataAuthorities: ["WV9PJN7XTmTLVwbutCLFxp8TyePee6Xq5mRq6Fti5Wc"],
    creatorKeys: ["4wa8FTHDBLNf1DCAWhNbqJ5ZRGkV8TQX1TaF2VMpNttM"],
    perMintAuthorities: false,
  },
  {
    tag: "securitize",
    issuerId: "securitize-ecosystem",
    issuerName: "Securitize",
    nameAffix: /\s+-\s+Securitize$/i,
    tickerSuffix: null,
    preIpo: false,
    mintProgram: null,
    metadataAuthorities: ["Ui3bQKRdTzNRv21sPuXTgmzuz4dLh3sH3B9Y5sxapSR", "D2kGPFTyGSeeTSCA1kEzKZNrdMvYKPLdZtrmAnnK6jCS"],
    creatorKeys: ["4Ej36rbuZKpN39DuMY94T2pKQf1fvK1ZgyN8otvh85kF"],
    perMintAuthorities: true,
  },
  {
    tag: "tessera",
    issuerId: "tessera-tokenized-pre-ipo-assets",
    issuerName: "Tessera Tokenized Pre-IPO Assets",
    nameAffix: /^T-\s*/,
    tickerSuffix: null,
    preIpo: true,
    mintProgram: null,
    metadataAuthorities: ["EXvTtxurWBUNNCtLojaN8ZBJFNJPZFSH3szoih9hh7YW"],
    creatorKeys: [],
    perMintAuthorities: false,
  },
];

export const MIN_KNOWN_MINTS = 3;
export const CREATOR_SAMPLE = 8;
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
  creations?: Map<string, Creation>;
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

export type Proof = "program" | "creator" | "allowlist";

export interface Admitted {
  mint: string;
  symbol: string;
  issuerId: string;
  proof: Proof;
}

export interface SupplementResult {
  assets: Asset[];
  added: Proposal[];
  proposed: Proposal[];
  rejected: Array<{ mint: string; symbol: string; reason: string }>;
  needsProfile: string[];
  needsCreation: string[];
  admitted: Admitted[];
  unproven: Array<{ mint: string; symbol: string; issuerId: string; reason: string }>;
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

// A creator key is trusted only when it is pinned in SUPPLEMENT_ISSUERS after review and onchain evidence still agrees: it signed
// the creation transactions of at least MIN_KNOWN_MINTS of a sample of the issuer's CoinGecko-sourced mints. Pinning keeps a shared
// co-signer, such as a relayer fee payer, from being learned as an issuer key. A mint whose creation a confirmed key signed is
// creator-attested.
export function creatorSample(assets: Asset[], issuerId: string): string[] {
  const sourced = [...new Set(sourcedMints(assets, issuerId))].sort();
  if (sourced.length < MIN_KNOWN_MINTS) return [];
  const size = Math.min(CREATOR_SAMPLE, sourced.length);
  return [...new Set(Array.from({ length: size }, (_, i) => sourced[Math.floor((i * sourced.length) / size)]))];
}

export function confirmedCreators(assets: Asset[], issuerId: string, creations: Map<string, Creation>, needs: Set<string> = new Set()): Set<string> {
  const counts = new Map<string, number>();
  for (const mint of creatorSample(assets, issuerId)) {
    const creation = creations.get(mint);
    if (!creation) {
      needs.add(mint);
      continue;
    }
    if (!creation.ok) continue;
    for (const signer of new Set(creation.signers)) if (signer !== mint) counts.set(signer, (counts.get(signer) ?? 0) + 1);
  }
  return new Set([...counts].filter(([, count]) => count >= MIN_KNOWN_MINTS).map(([signer]) => signer));
}

interface IssuerTrust {
  issuer: SupplementIssuer;
  freezeAuthorities: Set<string>;
  program: MintProgram | null;
  confirmed: Set<string>;
}

type CreatorCheck = { signed: true } | { signed: false; reason: string | null };

function creatorCheck(mint: string, trust: IssuerTrust, input: SupplementInput, needs: Set<string>): CreatorCheck {
  if (!input.creations || trust.issuer.mintProgram) return { signed: false, reason: null };
  const creation = input.creations.get(mint);
  if (!creation) {
    needs.add(mint);
    return { signed: false, reason: null };
  }
  if (!creation.ok) return { signed: false, reason: creation.reason };
  if (trust.confirmed.size === 0) return { signed: false, reason: "no creator key is confirmed onchain" };
  if (!creation.signers.some((signer) => trust.confirmed.has(signer))) return { signed: false, reason: "creation not signed by a confirmed creator key" };
  return { signed: true };
}

function proofOf(mint: string, trust: IssuerTrust, input: SupplementInput, needs: Set<string>): { proof: Proof | null; reason: string | null } {
  const freeze = input.authorities.get(mint)?.freezeAuthority ?? null;
  const perMint = trust.issuer.perMintAuthorities && trust.freezeAuthorities.size === 0;
  if (!perMint && (!freeze || !trust.freezeAuthorities.has(freeze))) return { proof: null, reason: "freeze authority differs from the issuer's verified mints" };
  if (attestation(mint, trust.program, input) === "attested") return { proof: "program", reason: null };
  const check = creatorCheck(mint, trust, input, needs);
  return check.signed ? { proof: "creator", reason: null } : { proof: null, reason: check.reason };
}

export function planSupplement(input: SupplementInput): SupplementResult {
  const assets = input.assets.map((asset) => ({ ...asset, tokens: [...asset.tokens] }));
  const byId = new Map(assets.map((asset) => [asset.rwaId, asset]));
  const knownMints = new Set(assets.flatMap((asset) => asset.tokens.map((token) => token.mint)));
  const result: SupplementResult = {
    assets: [],
    added: [],
    proposed: [],
    rejected: [],
    needsProfile: [],
    needsCreation: [],
    admitted: [],
    unproven: [],
    warnings: [],
  };
  const needs = new Set<string>();
  const trusts = new Map<string, IssuerTrust>();

  for (const issuer of SUPPLEMENT_ISSUERS) {
    const freezeAuthorities = issuerFreezeAuthorities(input.assets, issuer.issuerId, input.authorities);
    const creators = issuerCreators(input.assets, issuer.issuerId, input.candidates);
    const program = pinnedMintProgram(issuer, input, result.warnings);
    const learned = !issuer.mintProgram && input.creations ? confirmedCreators(input.assets, issuer.issuerId, input.creations, needs) : new Set<string>();
    const confirmed = new Set(issuer.creatorKeys.filter((key) => learned.has(key)));
    const sample = creatorSample(input.assets, issuer.issuerId);
    const sampled = !issuer.mintProgram && sample.length > 0 && sample.every((mint) => input.creations?.has(mint));
    if (sampled && issuer.creatorKeys.length > 0 && confirmed.size === 0) {
      result.warnings.push(`${issuer.issuerName}: no reviewed creator key signed ${MIN_KNOWN_MINTS} sampled creations, so no mint is creator-attested`);
    }
    for (const key of learned) if (!issuer.creatorKeys.includes(key) && sampled) result.warnings.push(`${issuer.issuerName}: unreviewed key ${key} co-signed sampled creations`);
    const trust: IssuerTrust = { issuer, freezeAuthorities, program, confirmed };
    const creatorProvable = issuer.creatorKeys.length > 0 && input.creations !== undefined && creatorSample(input.assets, issuer.issuerId).length > 0;
    // Some issuers give every mint its own freeze authority, so no shared key exists to compare; their mints need creator proof.
    const perMint = issuer.perMintAuthorities && freezeAuthorities.size === 0 && creatorProvable;
    trusts.set(issuer.issuerId, trust);
    const candidates = input.candidates
      .filter((candidate) => candidate.tags.includes(issuer.tag))
      .sort((a, b) => (a.mint < b.mint ? -1 : a.mint > b.mint ? 1 : 0));
    for (const candidate of candidates) {
      const symbol = candidate.symbol.toUpperCase();
      const reject = (reason: string) => result.rejected.push({ mint: candidate.mint, symbol, reason });
      if (knownMints.has(candidate.mint)) continue;
      if ((freezeAuthorities.size === 0 && !perMint) || (creators.size === 0 && !program && !creatorProvable)) {
        reject("issuer provenance is not established");
        continue;
      }
      if (perMint && !issuer.nameAffix.test(candidate.name)) {
        reject(`name lacks the ${issuer.issuerName} affix`);
        continue;
      }
      const freeze = input.authorities.get(candidate.mint)?.freezeAuthority ?? null;
      if (!perMint && (!freeze || !freezeAuthorities.has(freeze))) {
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
      const creator = attested === "attested" ? null : creatorCheck(candidate.mint, trust, input, needs);
      if (creator && !creator.signed && creator.reason) result.unproven.push({ mint: candidate.mint, symbol, issuerId: issuer.issuerId, reason: creator.reason });
      const proven = attested === "attested" || creator?.signed === true;
      if (!proven && perMint) {
        reject("creation not signed by the issuer's creator key");
        continue;
      }
      if (!proven) {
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

      const name = candidate.name.replace(issuer.nameAffix, "").trim();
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
      if (!proven && !allowed) {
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
  const added = new Set(result.added.map((proposal) => proposal.mint));
  for (const listing of result.assets.flatMap((asset) => asset.tokens)) {
    const trust = listing.issuerId === null ? undefined : trusts.get(listing.issuerId);
    if (!trust || !listing.issuerId || !listing.coinId.startsWith(JUPITER_COIN_PREFIX)) continue;
    const { proof, reason } = proofOf(listing.mint, trust, input, needs);
    result.admitted.push({ mint: listing.mint, symbol: listing.symbol, issuerId: listing.issuerId, proof: proof ?? "allowlist" });
    if (!proof && reason && !added.has(listing.mint)) result.unproven.push({ mint: listing.mint, symbol: listing.symbol, issuerId: listing.issuerId, reason });
  }
  result.needsCreation = [...needs].filter((mint) => !input.creations?.has(mint)).sort();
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
