import allowlistJson from "@/data/jupiter-allowlist.json";
import type { Asset, AssetClass } from "@/lib/domain/types";
import type { CoinGeckoClient } from "@/lib/sources/coingecko/client";
import { ASSET_CLASSES } from "@/lib/sources/coingecko/registry";
import type { FinnhubClient } from "@/lib/sources/finnhub/client";
import type { JupiterClient } from "@/lib/sources/jupiter/client";
import type { MintAuthorities } from "@/lib/sources/solana/mint";
import type { Creation } from "@/lib/sources/helius/creation";
import {
  JUPITER_COIN_PREFIX,
  planSupplement,
  SUPPLEMENT_ISSUERS,
  type AllowEntry,
  type Candidate,
  type ProgramAccount,
  type RwaRef,
  type SupplementResult,
} from "./supplement";

export interface SupplementDeps {
  jupiter: Pick<JupiterClient, "listTaggedTokens">;
  coingecko: Pick<CoinGeckoClient, "listRwas">;
  finnhub: Pick<FinnhubClient, "getProfile">;
  readAuthorities: (mints: string[]) => Promise<Map<string, MintAuthorities>>;
  readAccounts: (addresses: string[]) => Promise<Map<string, ProgramAccount>>;
  issuerLists: Array<() => Promise<Candidate[]>>;
  allowlist?: Map<string, AllowEntry>;
  readCreations?: (mints: string[]) => Promise<Map<string, Creation>>;
}

const MAX_PASSES = 4;

export function reviewedAllowlist(): Map<string, AllowEntry> {
  return new Map(Object.entries(allowlistJson as Record<string, AllowEntry>));
}

export async function supplementRegistry(assets: Asset[], deps: SupplementDeps): Promise<SupplementResult> {
  const tags = new Set(SUPPLEMENT_ISSUERS.map((issuer) => issuer.tag));
  const issuerIds = new Set(SUPPLEMENT_ISSUERS.map((issuer) => issuer.issuerId));
  const issuerMints = new Set(
    assets
      .flatMap((asset) => asset.tokens)
      .filter((token) => token.issuerId !== null && issuerIds.has(token.issuerId) && !token.coinId.startsWith(JUPITER_COIN_PREFIX))
      .map((token) => token.mint),
  );
  const verified = await deps.jupiter.listTaggedTokens("verified");
  const candidates: Candidate[] = verified
    .filter((token) => issuerMints.has(token.mint) || token.tags.some((tag) => tags.has(tag)))
    .map(({ mint, symbol, name, tags: tokenTags, isVerified, dev }) => ({ mint, symbol, name, tags: tokenTags, isVerified, dev }));
  const listed = new Set(candidates.map((candidate) => candidate.mint));
  for (const list of deps.issuerLists) {
    for (const candidate of await list()) {
      if (listed.has(candidate.mint)) continue;
      listed.add(candidate.mint);
      candidates.push(candidate);
    }
  }
  const admittedMints = deps.readCreations
    ? assets
        .flatMap((asset) => asset.tokens)
        .filter((token) => token.issuerId !== null && issuerIds.has(token.issuerId) && token.coinId.startsWith(JUPITER_COIN_PREFIX))
        .map((token) => token.mint)
    : [];
  const authorities = await deps.readAuthorities([...issuerMints, ...candidates.map((token) => token.mint), ...admittedMints]);
  const mintAuthorities = [...authorities.values()].map((value) => value.mintAuthority).filter((value): value is string => value !== null);
  const authorityAccounts = await deps.readAccounts(mintAuthorities);
  const lists = await Promise.all(ASSET_CLASSES.map((assetClass: AssetClass) => deps.coingecko.listRwas(assetClass)));
  const rwas: RwaRef[] = lists.flat().map((rwa) => ({ id: rwa.id, symbol: rwa.symbol, name: rwa.name, assetType: rwa.asset_type }));

  const input = {
    assets,
    candidates,
    authorities,
    authorityAccounts,
    rwas,
    profileNames: new Map<string, string>(),
    allowlist: deps.allowlist ?? reviewedAllowlist(),
    creations: deps.readCreations ? new Map<string, Creation>() : undefined,
  };
  let result = planSupplement(input);
  for (let pass = 0; pass < MAX_PASSES; pass++) {
    const profiles = [...new Set(result.needsProfile)].filter((symbol) => !input.profileNames.has(symbol));
    const creations = deps.readCreations ? result.needsCreation : [];
    if (profiles.length === 0 && creations.length === 0) break;
    if (creations.length > 0 && deps.readCreations && input.creations) {
      const known = input.creations;
      for (const [mint, creation] of await deps.readCreations(creations)) known.set(mint, creation);
      for (const mint of creations) if (!known.has(mint)) known.set(mint, { ok: false, reason: "creation not read" });
    }
    for (const symbol of profiles) {
      const profile = await deps.finnhub.getProfile(symbol).catch(() => null);
      input.profileNames.set(symbol, profile?.name ?? "");
    }
    result = planSupplement(input);
  }
  return result;
}
