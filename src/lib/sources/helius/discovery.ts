import { z } from "zod";
import { base58Encode } from "@/lib/sources/solana/base58";
import { HeliusRpcError, type HeliusRpc } from "./rpc";

export const GPA_PAGE_LIMIT = 5_000;
export const GPA_MAX_PAGES = 20;
export const ASSET_BATCH_LIMIT = 1_000;
const MAX_RECORDS = GPA_PAGE_LIMIT * GPA_MAX_PAGES;
const PUBKEY = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
const pubkey = z.string().regex(PUBKEY);

const programAccount = z.object({
  pubkey,
  account: z.object({ owner: pubkey, data: z.tuple([z.string().max(64), z.literal("base64")]) }),
});
const gpaV2Schema = z.object({
  accounts: z.array(programAccount).max(GPA_PAGE_LIMIT),
  paginationKey: z.string().max(128).nullish(),
});
const gpaSchema = z.array(programAccount).max(MAX_RECORDS);

export interface RecordFilter {
  program: string;
  discriminator: string;
  offset: number;
}

export interface ProgramRecord {
  address: string;
  mint: string;
}

export interface Enumeration {
  records: ProgramRecord[];
  complete: boolean;
  paged: boolean;
}

function toRecord(account: z.infer<typeof programAccount>, program: string): ProgramRecord | null {
  if (account.account.owner !== program) return null;
  const bytes = Buffer.from(account.account.data[0], "base64");
  if (bytes.length !== 32) return null;
  return { address: account.pubkey, mint: base58Encode(Uint8Array.from(bytes)) };
}

// Lists every account of an issuance program that starts with the pinned discriminator and returns only the 32 bytes where the
// account records its mint. Helius getProgramAccountsV2 pages with a cursor; plain getProgramAccounts is the fallback when V2 is
// not offered. Every record is only a candidate: planSupplement still reads the mint and its authority account before admitting it.
export async function enumerateProgramRecords(rpc: HeliusRpc, filter: RecordFilter, maxPages = GPA_MAX_PAGES): Promise<Enumeration> {
  if (!PUBKEY.test(filter.program) || !/^[0-9a-f]{16}$/.test(filter.discriminator)) throw new RangeError("Invalid record filter");
  const config = {
    encoding: "base64",
    filters: [{ memcmp: { offset: 0, bytes: Buffer.from(filter.discriminator, "hex").toString("base64"), encoding: "base64" } }],
    dataSlice: { offset: filter.offset, length: 32 },
  };
  const records = new Map<string, ProgramRecord>();
  const add = (accounts: Array<z.infer<typeof programAccount>>) => {
    for (const account of accounts) {
      const record = toRecord(account, filter.program);
      if (record) records.set(record.address, record);
    }
  };
  try {
    let paginationKey: string | null = null;
    for (let page = 0; page < maxPages; page++) {
      const params: Record<string, unknown> = { ...config, limit: GPA_PAGE_LIMIT, ...(paginationKey ? { paginationKey } : {}) };
      const result: z.infer<typeof gpaV2Schema> = await rpc.call("getProgramAccountsV2", [filter.program, params], gpaV2Schema);
      add(result.accounts);
      paginationKey = result.paginationKey ?? null;
      if (!paginationKey) return { records: [...records.values()], complete: true, paged: true };
    }
    return { records: [...records.values()], complete: false, paged: true };
  } catch (error) {
    if (!(error instanceof HeliusRpcError)) throw error;
  }
  records.clear();
  add(await rpc.call("getProgramAccounts", [filter.program, config], gpaSchema));
  return { records: [...records.values()], complete: true, paged: false };
}

const text = z.string().max(400);
const dasAsset = z.object({
  id: pubkey,
  content: z.object({ metadata: z.object({ symbol: text.nullish(), name: text.nullish() }).nullish() }).nullish(),
  token_info: z.object({ supply: z.union([z.number().nonnegative(), z.string().regex(/^\d{1,40}$/)]).nullish() }).nullish(),
});
const assetBatchSchema = z.array(z.unknown().nullable()).max(ASSET_BATCH_LIMIT);

export interface TokenMetadata {
  mint: string;
  symbol: string | null;
  name: string | null;
  supply: bigint | null;
}

const clean = (value: string | null | undefined) => {
  const trimmed = value?.replace(/\0/g, "").trim();
  return trimmed ? trimmed : null;
};
const toSupply = (value: number | string | null | undefined): bigint | null => {
  if (value === null || value === undefined) return null;
  if (typeof value === "string") return BigInt(value);
  return Number.isSafeInteger(value) ? BigInt(value) : null;
};

const authorityPageSchema = z.object({ items: z.array(z.unknown()).max(ASSET_BATCH_LIMIT) });
export const AUTHORITY_MAX_PAGES = 10;

function toMetadata(item: unknown): TokenMetadata | null {
  const asset = dasAsset.safeParse(item);
  if (!asset.success) return null;
  const metadata = asset.data.content?.metadata;
  return { mint: asset.data.id, symbol: clean(metadata?.symbol), name: clean(metadata?.name), supply: toSupply(asset.data.token_info?.supply) };
}

export interface AuthorityAssets {
  assets: TokenMetadata[];
  complete: boolean;
}

// Lists the fungible tokens whose metadata names this update authority. Anyone can name any key as their token's update
// authority, so the result only nominates candidates.
export async function listAssetsByAuthority(rpc: HeliusRpc, authority: string, maxPages = AUTHORITY_MAX_PAGES): Promise<AuthorityAssets> {
  if (!PUBKEY.test(authority)) throw new RangeError("Invalid authority");
  const assets = new Map<string, TokenMetadata>();
  for (let page = 1; page <= maxPages; page++) {
    const params = { authorityAddress: authority, page, limit: ASSET_BATCH_LIMIT, displayOptions: { showFungible: true } };
    const { items } = await rpc.call("getAssetsByAuthority", params, authorityPageSchema);
    for (const item of items) {
      const metadata = toMetadata(item);
      if (metadata) assets.set(metadata.mint, metadata);
    }
    if (items.length < ASSET_BATCH_LIMIT) return { assets: [...assets.values()], complete: true };
  }
  return { assets: [...assets.values()], complete: false };
}

// DAS metadata is issuer-controlled text. Callers use it to place a token on a company, never to decide whether it is authentic.
export async function readTokenMetadata(rpc: HeliusRpc, mints: string[]): Promise<Map<string, TokenMetadata>> {
  const unique = [...new Set(mints)].filter((mint) => PUBKEY.test(mint));
  const result = new Map<string, TokenMetadata>();
  for (let i = 0; i < unique.length; i += ASSET_BATCH_LIMIT) {
    const batch = unique.slice(i, i + ASSET_BATCH_LIMIT);
    const wanted = new Set(batch);
    const items = await rpc.call("getAssetBatch", { ids: batch }, assetBatchSchema);
    for (const item of items) {
      const metadata = toMetadata(item);
      if (metadata && wanted.has(metadata.mint)) result.set(metadata.mint, metadata);
    }
  }
  return result;
}
