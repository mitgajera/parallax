import { z } from "zod";
import { fetchJson } from "@/lib/sources/http";
import type { Candidate } from "./supplement";

export const BACKPACK_ASSETS_URL = "https://api.backpack.exchange/api/v1/assets";
const US_LISTING = /^([A-Z]{1,5}(?:\.[ABC])?)\.US$/;
const pubkey = z.string().regex(/^[1-9A-HJ-NP-Za-km-z]{32,44}$/);

const MAX_ASSETS = 50_000;
const MAX_TOKENS_PER_ASSET = 50;
const text = z.string().max(200);

const assetsSchema = z
  .array(
    z.object({
      symbol: text,
      displayName: text,
      tokens: z
        .array(
          z.object({
            blockchain: text,
            contractAddress: text.nullish(),
            depositEnabled: z.boolean().nullish(),
            withdrawEnabled: z.boolean().nullish(),
          }),
        )
        .max(MAX_TOKENS_PER_ASSET)
        .nullish(),
    }),
  )
  .max(MAX_ASSETS);

// Backpack's public asset list names the Solana mint of each stock it issues. It only nominates candidates: every mint still has
// to pass the onchain provenance checks in planSupplement. Mints that cannot move on or off the exchange have no onchain market.
// With skipUnnamed, an entry whose display name is just its listing symbol is left to the onchain enumeration, which reads the
// company name from the token's own metadata.
export async function listBackpackStocks(fetchImpl?: typeof fetch, options: { skipUnnamed?: boolean } = {}): Promise<Candidate[]> {
  const assets = await fetchJson(BACKPACK_ASSETS_URL, { schema: assetsSchema, fetchImpl, timeoutMs: 30_000 });
  return assets.flatMap((asset) => {
    const ticker = US_LISTING.exec(asset.symbol)?.[1];
    const solana = asset.tokens?.find((token) => token.blockchain === "Solana");
    const mint = solana?.contractAddress;
    if (!ticker || !mint || !pubkey.safeParse(mint).success || !solana.depositEnabled || !solana.withdrawEnabled) return [];
    if (options.skipUnnamed && asset.displayName.trim() === asset.symbol) return [];
    return [{ mint, symbol: ticker, name: asset.displayName, tags: ["backpack"], isVerified: false, dev: null }];
  });
}
