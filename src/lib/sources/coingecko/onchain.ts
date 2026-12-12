import { z } from "zod";
import { serverEnv } from "@/lib/env";
import { fetchJson } from "@/lib/sources/http";
import { createRateLimiter } from "@/lib/sources/rate-limit";
import { COINGECKO_BASE_URL } from "./client";

const SOLANA_ADDRESS = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
const decimalString = z.string().regex(/^-?\d+(\.\d+)?(e[-+]?\d+)?$/i);

export const onchainTradeSchema = z.object({
  id: z.string(),
  attributes: z.object({
    pool_address: z.string(),
    pool_dex: z.string().nullish(),
    block_timestamp: z.string(),
    tx_hash: z.string(),
    kind: z.enum(["buy", "sell"]),
    from_token_address: z.string(),
    to_token_address: z.string(),
    from_token_amount: decimalString,
    to_token_amount: decimalString,
    price_from_in_usd: decimalString.nullish(),
    price_to_in_usd: decimalString.nullish(),
    volume_in_usd: decimalString,
    is_anomalous: z.boolean().nullish(),
  }),
});
export type OnchainTrade = z.infer<typeof onchainTradeSchema>;

const tradesResponseSchema = z.object({ data: z.array(onchainTradeSchema) });

const ohlcvRowSchema = z.tuple([z.number(), z.number(), z.number(), z.number(), z.number(), z.number()]);
export type OhlcvRow = z.infer<typeof ohlcvRowSchema>;

const ohlcvResponseSchema = z.object({
  data: z.object({ attributes: z.object({ ohlcv_list: z.array(ohlcvRowSchema) }) }),
});

export const topHolderSchema = z.object({
  rank: z.number().int(),
  address: z.string(),
  label: z.string().nullish(),
  amount: decimalString,
  percentage: decimalString,
  value: decimalString.nullish(),
});
export type TopHolder = z.infer<typeof topHolderSchema>;

const topHoldersResponseSchema = z.object({
  data: z.object({
    attributes: z.object({
      last_updated_at: z.string().nullish(),
      holders: z.array(topHolderSchema),
    }),
  }),
});
export type TopHolders = z.infer<typeof topHoldersResponseSchema>["data"]["attributes"];

const holdersChartResponseSchema = z.object({
  data: z.object({
    attributes: z.object({ token_holders_list: z.array(z.tuple([z.string(), z.number()])) }),
  }),
});
export type HoldersChartRow = [string, number];

export type OhlcvTimeframe = "day" | "hour" | "minute";

export const OHLCV_AGGREGATES: Record<OhlcvTimeframe, readonly number[]> = { minute: [1, 5, 15], hour: [1, 4, 12], day: [1] };

export interface OnchainClient {
  readonly callCount: number;
  getTokenTrades(mint: string, options?: { perPage?: number }): Promise<OnchainTrade[]>;
  getTokenOhlcv(mint: string, timeframe: OhlcvTimeframe, options?: { limit?: number; aggregate?: number }): Promise<OhlcvRow[]>;
  getTokenTopHolders(mint: string, holders?: number): Promise<TopHolders>;
  getTokenHoldersChart(mint: string, days?: "7" | "30" | "max"): Promise<HoldersChartRow[]>;
}

export interface OnchainClientOptions {
  apiKey: string;
  fetchImpl?: typeof fetch;
  baseUrl?: string;
  minIntervalMs?: number;
  timeoutMs?: number;
  sleep?: (ms: number) => Promise<void>;
}

const NETWORK = "solana";

function tokenPath(mint: string): string {
  if (!SOLANA_ADDRESS.test(mint)) throw new Error("Invalid Solana token address");
  return `/onchain/networks/${NETWORK}/tokens/${encodeURIComponent(mint)}`;
}

export function createOnchainClient(options: OnchainClientOptions): OnchainClient {
  const { apiKey, fetchImpl = fetch, baseUrl = COINGECKO_BASE_URL, minIntervalMs = 150, timeoutMs = 8_000, sleep } = options;
  if (!apiKey) throw new Error("CoinGecko API key is required");
  const limiter = createRateLimiter(minIntervalMs);
  let callCount = 0;
  const countingFetch: typeof fetch = (input, init) => {
    callCount++;
    return fetchImpl(input, init);
  };

  function get<S extends z.ZodType>(path: string, params: Record<string, string>, schema: S): Promise<z.infer<S>> {
    const query = new URLSearchParams(params).toString();
    const url = `${baseUrl}${path}${query ? `?${query}` : ""}`;
    return limiter.schedule(() =>
      fetchJson(url, { schema, headers: { "x-cg-pro-api-key": apiKey }, fetchImpl: countingFetch, sleep, timeoutMs, retries: 1 }),
    );
  }

  return {
    get callCount() {
      return callCount;
    },
    getTokenTrades: async (mint, { perPage = 25 } = {}) => {
      const body = await get(`${tokenPath(mint)}/trades`, { per_page: String(Math.min(300, Math.max(1, perPage))) }, tradesResponseSchema);
      return body.data;
    },
    getTokenOhlcv: async (mint, timeframe, { limit = 72, aggregate = 1 } = {}) => {
      if (!OHLCV_AGGREGATES[timeframe]?.includes(aggregate)) throw new Error("Unsupported OHLCV aggregate");
      const body = await get(
        `${tokenPath(mint)}/ohlcv/${timeframe}`,
        { aggregate: String(aggregate), limit: String(Math.min(1000, Math.max(1, limit))), currency: "usd" },
        ohlcvResponseSchema,
      );
      return body.data.attributes.ohlcv_list;
    },
    getTokenTopHolders: async (mint, holders = 10) => {
      const body = await get(`${tokenPath(mint)}/top_holders`, { holders: String(Math.min(40, Math.max(1, holders))) }, topHoldersResponseSchema);
      return body.data.attributes;
    },
    getTokenHoldersChart: async (mint, days = "7") => {
      const body = await get(`${tokenPath(mint)}/holders_chart`, { days }, holdersChartResponseSchema);
      return body.data.attributes.token_holders_list;
    },
  };
}

let defaultClient: OnchainClient | null = null;

export function onchainClient(): OnchainClient {
  defaultClient ??= createOnchainClient({ apiKey: serverEnv().COINGECKO_API_KEY });
  return defaultClient;
}
