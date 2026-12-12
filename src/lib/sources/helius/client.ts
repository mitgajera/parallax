import type { HeldBalance } from "@/lib/holdings/model";
import { heliusRpcUrl } from "@/lib/env";
import { HeliusError, heliusRequest } from "./http";
import { dasAssetSchema, searchAssetsResponseSchema } from "./schemas";

export const DAS_PAGE_LIMIT = 1000;
export const DAS_MAX_PAGES = 3;
export const DAS_TIMEOUT_MS = 8_000;
const MINT = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

export interface FungibleBalances {
  balances: Map<string, HeldBalance>;
  complete: boolean;
}

export interface HeliusClient {
  getFungibleBalances(owner: string): Promise<FungibleBalances>;
}

export interface HeliusClientOptions {
  apiKey: string;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
  maxPages?: number;
}

function toRaw(balance: number | string): bigint | null {
  if (typeof balance === "string") return BigInt(balance);
  return Number.isSafeInteger(balance) ? BigInt(balance) : null;
}

export function createHeliusClient(options: HeliusClientOptions): HeliusClient {
  const { apiKey, fetchImpl = fetch, timeoutMs = DAS_TIMEOUT_MS, maxPages = DAS_MAX_PAGES } = options;
  const url = heliusRpcUrl(apiKey);

  async function getFungibleBalances(owner: string): Promise<FungibleBalances> {
    if (!MINT.test(owner)) throw new RangeError("Invalid owner address");
    const balances = new Map<string, HeldBalance>();
    for (let page = 1; page <= maxPages; page++) {
      const response = await heliusRequest({
        operation: "searchAssets",
        url,
        method: "POST",
        body: {
          jsonrpc: "2.0",
          id: "parallax-holdings",
          method: "searchAssets",
          params: { ownerAddress: owner, tokenType: "fungible", page, limit: DAS_PAGE_LIMIT },
        },
        schema: searchAssetsResponseSchema,
        fetchImpl,
        timeoutMs,
      });
      if ("error" in response) throw new HeliusError(200, "searchAssets", "returned an RPC error");
      const { items } = response.result;
      for (const item of items) {
        const asset = dasAssetSchema.safeParse(item);
        if (!asset.success) continue;
        const info = asset.data.token_info;
        if (!MINT.test(asset.data.id) || info?.balance == null || info.decimals == null) continue;
        const amountRaw = toRaw(info.balance);
        if (amountRaw === null || amountRaw <= 0n || balances.has(asset.data.id)) continue;
        balances.set(asset.data.id, { mint: asset.data.id, amountRaw, decimals: info.decimals });
      }
      if (items.length < DAS_PAGE_LIMIT) return { balances, complete: true };
    }
    return { balances, complete: false };
  }

  return { getFungibleBalances };
}
