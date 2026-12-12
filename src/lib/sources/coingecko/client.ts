import { z } from "zod";
import type { AssetClass } from "@/lib/domain/types";
import { serverEnv } from "@/lib/env";
import { fetchJson } from "@/lib/sources/http";
import { createRateLimiter } from "@/lib/sources/rate-limit";

export const COINGECKO_BASE_URL = "https://pro-api.coingecko.com/api/v3";

export const rwaListItemSchema = z.object({
  id: z.string(),
  symbol: z.string(),
  name: z.string(),
  asset_type: z.string(),
});
export type RwaListItem = z.infer<typeof rwaListItemSchema>;

export const issuerListItemSchema = z.object({ id: z.string(), name: z.string() });
export type IssuerListItem = z.infer<typeof issuerListItemSchema>;

const platformsSchema = z.record(z.string(), z.string().nullable());

export const issuerTokenSchema = z.object({
  id: z.string(),
  symbol: z.string(),
  name: z.string(),
  platforms: platformsSchema,
});
export type IssuerToken = z.infer<typeof issuerTokenSchema>;

export const issuerSchema = z.object({
  id: z.string(),
  name: z.string(),
  tokens: z.array(issuerTokenSchema),
});
export type Issuer = z.infer<typeof issuerSchema>;

export const rwaTokenSchema = z.object({
  id: z.string(),
  symbol: z.string(),
  name: z.string(),
  platforms: platformsSchema,
  issuer_details: z.object({ id: z.string().nullable(), name: z.string() }).nullable().optional(),
});
export type RwaToken = z.infer<typeof rwaTokenSchema>;

export const tokenizedMarketDataSchema = z.object({
  current_price: z.number().nullable().optional(),
  market_cap: z.number().nullable().optional(),
  total_volume: z.number().nullable().optional(),
  last_updated: z.string().nullable().optional(),
});

export const rwaDetailSchema = z.object({
  id: z.string(),
  symbol: z.string(),
  name: z.string(),
  asset_type: z.string(),
  tokens: z.array(rwaTokenSchema).default([]),
  tokenized_market_data: tokenizedMarketDataSchema.nullable().optional(),
});
export type RwaDetail = z.infer<typeof rwaDetailSchema>;

export const rwaTickerSchema = z.object({
  base: z.string(),
  target: z.string(),
  market: z.object({ name: z.string(), identifier: z.string() }),
  converted_last: z.object({ usd: z.number().nullable().optional() }),
  converted_volume: z.object({ usd: z.number().nullable().optional() }),
  bid_ask_spread_percentage: z.number().nullable().optional(),
  cost_to_move_up_usd: z.number().nullable().optional(),
  cost_to_move_down_usd: z.number().nullable().optional(),
  is_stale: z.boolean().nullable().optional(),
  is_anomaly: z.boolean().nullable().optional(),
  last_traded_at: z.string().nullable().optional(),
  coin_id: z.string().nullable().optional(),
});
export type RwaTicker = z.infer<typeof rwaTickerSchema>;

const rwaTickersResponseSchema = z.object({ tickers: z.array(rwaTickerSchema) });

export const rwaMarketChartSchema = z.object({
  tokenized_prices: z.array(z.tuple([z.number(), z.number().nullable()])),
});
export type RwaMarketChart = z.infer<typeof rwaMarketChartSchema>;

export const exchangeRateSchema = z.object({
  name: z.string(),
  unit: z.string(),
  value: z.number(),
  type: z.string(),
});

export const exchangeRatesSchema = z.object({ rates: z.record(z.string(), exchangeRateSchema) });
export type ExchangeRates = z.infer<typeof exchangeRatesSchema>;

export const simplePriceSchema = z.record(z.string(), z.record(z.string(), z.number().nullable()));
export type SimplePrice = z.infer<typeof simplePriceSchema>;

export const ONCHAIN_PRICE_BATCH_SIZE = 100;
const SOLANA_ADDRESS = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
const onchainValuesSchema = z.record(z.string(), z.string().nullable());

export const onchainTokenPriceSchema = z.object({
  data: z.object({
    attributes: z.object({
      token_prices: onchainValuesSchema,
      total_reserve_in_usd: onchainValuesSchema.optional(),
    }),
  }),
});

export interface OnchainTokenPrice {
  priceUsd: number;
  reserveUsd: number;
}

function positiveDecimal(value: string | null | undefined): number | null {
  if (typeof value !== "string" || !/^\d+(\.\d+)?(e[-+]?\d+)?$/i.test(value)) return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
}

export type ChartInterval = "hourly" | "daily";

export interface CoinGeckoClient {
  readonly callCount: number;
  listRwas(assetType: AssetClass): Promise<RwaListItem[]>;
  listIssuers(): Promise<IssuerListItem[]>;
  getIssuer(issuerId: string): Promise<Issuer>;
  getRwa(rwaId: string, options?: { marketData?: boolean }): Promise<RwaDetail>;
  getRwaTickers(rwaId: string, options?: { page?: number; depth?: boolean }): Promise<RwaTicker[]>;
  getRwaMarketChart(rwaId: string, days: number, interval?: ChartInterval): Promise<RwaMarketChart>;
  getExchangeRates(): Promise<ExchangeRates>;
  getSimplePrice(ids: string[], vsCurrencies?: string[]): Promise<SimplePrice>;
  getOnchainTokenPrices(mints: string[]): Promise<Map<string, OnchainTokenPrice>>;
}

export interface CoinGeckoClientOptions {
  apiKey: string;
  fetchImpl?: typeof fetch;
  baseUrl?: string;
  minIntervalMs?: number;
  timeoutMs?: number;
  sleep?: (ms: number) => Promise<void>;
}

export function createCoinGeckoClient(options: CoinGeckoClientOptions): CoinGeckoClient {
  const { apiKey, fetchImpl = fetch, baseUrl = COINGECKO_BASE_URL, minIntervalMs = 150, timeoutMs, sleep } = options;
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
      fetchJson(url, { schema, headers: { "x-cg-pro-api-key": apiKey }, fetchImpl: countingFetch, sleep, timeoutMs }),
    );
  }

  const segment = (id: string) => {
    if (!id) throw new Error("Empty CoinGecko id");
    return encodeURIComponent(id);
  };

  return {
    get callCount() {
      return callCount;
    },
    listRwas: (assetType) => get("/rwas/list", { asset_type: assetType }, z.array(rwaListItemSchema)),
    listIssuers: () => get("/rwas/issuers/list", {}, z.array(issuerListItemSchema)),
    getIssuer: (issuerId) => get(`/rwas/issuers/${segment(issuerId)}`, {}, issuerSchema),
    getRwa: (rwaId, { marketData = false } = {}) =>
      get(
        `/rwas/${segment(rwaId)}`,
        marketData ? { tokens: "true", tokenized_market_data: "true" } : { tokens: "true" },
        rwaDetailSchema,
      ),
    getRwaTickers: async (rwaId, { page = 1, depth = true } = {}) => {
      const body = await get(
        `/rwas/${segment(rwaId)}/tickers`,
        { depth: String(depth), page: String(page) },
        rwaTickersResponseSchema,
      );
      return body.tickers;
    },
    getRwaMarketChart: (rwaId, days, interval = "hourly") =>
      get(`/rwas/${segment(rwaId)}/market_chart`, { days: String(days), interval }, rwaMarketChartSchema),
    getExchangeRates: () => get("/exchange_rates", {}, exchangeRatesSchema),
    getSimplePrice: (ids, vsCurrencies = ["usd"]) => {
      if (ids.length === 0) return Promise.resolve({});
      return get(
        "/simple/price",
        { ids: ids.join(","), vs_currencies: vsCurrencies.join(","), include_last_updated_at: "true" },
        simplePriceSchema,
      );
    },
    getOnchainTokenPrices: async (mints) => {
      const unique = [...new Set(mints)];
      if (unique.some((mint) => !SOLANA_ADDRESS.test(mint))) throw new Error("Invalid Solana token address");
      const result = new Map<string, OnchainTokenPrice>();
      for (let i = 0; i < unique.length; i += ONCHAIN_PRICE_BATCH_SIZE) {
        const batch = unique.slice(i, i + ONCHAIN_PRICE_BATCH_SIZE);
        const body = await get(
          `/onchain/simple/networks/solana/token_price/${batch.join(",")}`,
          { include_total_reserve_in_usd: "true" },
          onchainTokenPriceSchema,
        );
        const { token_prices: prices, total_reserve_in_usd: reserves = {} } = body.data.attributes;
        for (const mint of batch) {
          const priceUsd = positiveDecimal(prices[mint]);
          const reserveUsd = positiveDecimal(reserves[mint]);
          if (priceUsd !== null && reserveUsd !== null) result.set(mint, { priceUsd, reserveUsd });
        }
      }
      return result;
    },
  };
}

let defaultClient: CoinGeckoClient | null = null;

export function coinGeckoClient(): CoinGeckoClient {
  defaultClient ??= createCoinGeckoClient({ apiKey: serverEnv().COINGECKO_API_KEY });
  return defaultClient;
}
