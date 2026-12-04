import type { z } from "zod";
import type { ExecutionQuote, LadderPoint, ScaledUiMultiplier, TokenQuote } from "@/lib/domain/types";
import { serverEnv } from "@/lib/env";
import { activeMultiplier, rawToUiAmount } from "@/lib/pricing/units";
import { fetchJson, HttpError } from "@/lib/sources/http";
import { createRateLimiter, type RateLimiter } from "@/lib/sources/rate-limit";
import { orderSchema, priceEntrySchema, priceResponseSchema, searchResponseSchema } from "./schemas";

export const JUPITER_BASE_URL = "https://api.jup.ag";
export const JUPITER_KEYLESS_INTERVAL_MS = 2100;
export const JUPITER_KEYED_INTERVAL_MS = 1100;
export const PRICE_BATCH_SIZE = 50;
export const USDC_MINT = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
export const USDC_DECIMALS = 6;

const MINT_PATTERN = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

export interface PriceResult {
  token: TokenQuote;
  stockReference: { price: number; observedAt: number } | null;
}

export interface ExecutionQuoteRequest {
  inputMint: string;
  outputMint: string;
  amountRaw: string | bigint;
  inputDecimals: number;
  outputDecimals: number;
  inputMultiplier: ScaledUiMultiplier | null;
  outputMultiplier: ScaledUiMultiplier | null;
  tokenSide: "input" | "output";
  now: number;
}

export interface LadderRequest {
  tokenMint: string;
  tokenDecimals: number;
  tokenMultiplier: ScaledUiMultiplier | null;
  tokenPricePerShareUsd: number;
  side: "buy" | "sell";
  sizesUsd: number[];
  now: number;
}

export interface LadderResult {
  points: LadderPoint[];
  skipped: Array<{ sizeUsd: number; reason: string }>;
}

export interface Lookalike {
  mint: string;
  symbol: string;
  name: string;
  isVerified: boolean;
  tags: string[];
}

export interface JupiterClient {
  getPrices(mints: string[], now: number): Promise<Map<string, PriceResult>>;
  getExecutionQuote(request: ExecutionQuoteRequest): Promise<ExecutionQuote>;
  buildLadder(request: LadderRequest): Promise<LadderResult>;
  findLookalikes(input: { query: string; verifiedMints: Set<string> }): Promise<Lookalike[]>;
}

export interface JupiterClientOptions {
  apiKey?: string;
  fetchImpl?: typeof fetch;
  rateLimiter?: RateLimiter;
}

export class NoRouteError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "NoRouteError";
  }
}

function assertMint(mint: string): void {
  if (!MINT_PATTERN.test(mint)) throw new RangeError(`Invalid mint: ${JSON.stringify(mint)}`);
}

export function toScaledUiMultiplier(config: z.infer<typeof priceEntrySchema>["scaledUiConfig"]): ScaledUiMultiplier | null {
  if (!config) return null;
  const next = config.newMultiplier ?? null;
  const nextEffectiveAt = config.newMultiplierEffectiveAt ? Date.parse(config.newMultiplierEffectiveAt) : null;
  return {
    current: config.multiplier,
    next: next !== null && nextEffectiveAt !== null ? next : null,
    nextEffectiveAt: next !== null && nextEffectiveAt !== null ? nextEffectiveAt : null,
  };
}

export function uiToRaw(uiAmount: number, decimals: number): bigint {
  if (!Number.isFinite(uiAmount) || uiAmount < 0 || uiAmount >= 1e21) {
    throw new RangeError(`Cannot convert amount ${uiAmount} to raw units`);
  }
  if (!Number.isInteger(decimals) || decimals < 0 || decimals > 30) throw new RangeError(`Invalid decimals: ${decimals}`);
  return BigInt(uiAmount.toFixed(decimals).replace(".", ""));
}

export function createJupiterClient(options: JupiterClientOptions = {}): JupiterClient {
  const { apiKey, fetchImpl } = options;
  const rateLimiter =
    options.rateLimiter ?? createRateLimiter(apiKey ? JUPITER_KEYED_INTERVAL_MS : JUPITER_KEYLESS_INTERVAL_MS);
  const headers: Record<string, string> = apiKey ? { "x-api-key": apiKey } : {};

  function get<S extends z.ZodType>(path: string, params: Record<string, string>, schema: S): Promise<z.infer<S>> {
    const query = Object.entries(params)
      .map(([key, value]) => `${key}=${key === "ids" ? value : encodeURIComponent(value)}`)
      .join("&");
    return rateLimiter.schedule(() => fetchJson(`${JUPITER_BASE_URL}${path}?${query}`, { schema, fetchImpl, headers }));
  }

  async function getPrices(mints: string[], now: number): Promise<Map<string, PriceResult>> {
    const unique = [...new Set(mints)];
    unique.forEach(assertMint);
    const result = new Map<string, PriceResult>();
    for (let i = 0; i < unique.length; i += PRICE_BATCH_SIZE) {
      const batch = unique.slice(i, i + PRICE_BATCH_SIZE);
      const response = await get("/price/v3", { ids: batch.join(",") }, priceResponseSchema);
      for (const mint of batch) {
        const parsed = priceEntrySchema.safeParse(response[mint]);
        if (!parsed.success) continue;
        const entry = parsed.data;
        if (!(entry.usdPrice > 0)) continue;
        result.set(mint, {
          token: {
            mint,
            pricePerShareUsd: entry.usdPrice,
            multiplier: toScaledUiMultiplier(entry.scaledUiConfig),
            decimals: entry.decimals,
            liquidityUsd: entry.liquidity ?? null,
            observedAt: now,
            source: "jupiter",
          },
          stockReference:
            entry.stockData && entry.stockData.price > 0
              ? { price: entry.stockData.price, observedAt: Date.parse(entry.stockData.updatedAt) }
              : null,
        });
      }
    }
    return result;
  }

  async function getExecutionQuote(request: ExecutionQuoteRequest): Promise<ExecutionQuote> {
    const { inputMint, outputMint, tokenSide, now } = request;
    assertMint(inputMint);
    assertMint(outputMint);
    const amountRaw = BigInt(request.amountRaw);
    if (amountRaw <= 0n) throw new RangeError("Quote amount must be positive");

    let order: z.infer<typeof orderSchema>;
    try {
      order = await get("/swap/v2/order", { inputMint, outputMint, amount: amountRaw.toString() }, orderSchema);
    } catch (error) {
      if (error instanceof HttpError && error.status >= 400 && error.status < 500 && error.status !== 429) {
        throw new NoRouteError(`No route for ${inputMint} to ${outputMint} (HTTP ${error.status})`);
      }
      throw error;
    }
    if (!("outAmount" in order)) {
      throw new NoRouteError(`No route for ${inputMint} to ${outputMint}: ${order.errorCode ?? order.error ?? order.errorMessage}`);
    }
    if (order.inputMint !== inputMint || order.outputMint !== outputMint) {
      throw new Error("Jupiter order returned mismatched mints");
    }
    if (order.outAmount === "0" || order.inAmount === "0") {
      throw new NoRouteError(`No route for ${inputMint} to ${outputMint}: zero amount`);
    }

    const shares =
      tokenSide === "output"
        ? rawToUiAmount(order.outAmount, request.outputDecimals, activeMultiplier(request.outputMultiplier, now))
        : rawToUiAmount(order.inAmount, request.inputDecimals, activeMultiplier(request.inputMultiplier, now));
    const usd = tokenSide === "output" ? order.inUsdValue : order.outUsdValue;
    if (!(shares > 0) || !(usd > 0)) throw new NoRouteError("Quote has no usable amounts");

    return {
      inputMint,
      outputMint,
      inAmountRaw: order.inAmount,
      outAmountRaw: order.outAmount,
      inUsd: order.inUsdValue,
      outUsd: order.outUsdValue,
      effectivePricePerShareUsd: usd / shares,
      feeBps: order.feeBps,
      router: order.router,
      observedAt: now,
    };
  }

  async function buildLadder(request: LadderRequest): Promise<LadderResult> {
    const { tokenMint, tokenDecimals, tokenMultiplier, tokenPricePerShareUsd, side, sizesUsd, now } = request;
    if (!(tokenPricePerShareUsd > 0)) throw new RangeError("Token price per share must be positive");
    const points: LadderPoint[] = [];
    const skipped: LadderResult["skipped"] = [];
    for (const sizeUsd of sizesUsd) {
      if (!(sizeUsd > 0)) {
        skipped.push({ sizeUsd, reason: "invalid size" });
        continue;
      }
      try {
        const quote =
          side === "buy"
            ? await getExecutionQuote({
                inputMint: USDC_MINT,
                outputMint: tokenMint,
                amountRaw: uiToRaw(sizeUsd, USDC_DECIMALS),
                inputDecimals: USDC_DECIMALS,
                outputDecimals: tokenDecimals,
                inputMultiplier: null,
                outputMultiplier: tokenMultiplier,
                tokenSide: "output",
                now,
              })
            : await getExecutionQuote({
                inputMint: tokenMint,
                outputMint: USDC_MINT,
                amountRaw: sellAmountRaw(sizeUsd, tokenPricePerShareUsd, tokenMultiplier, tokenDecimals, now),
                inputDecimals: tokenDecimals,
                outputDecimals: USDC_DECIMALS,
                inputMultiplier: tokenMultiplier,
                outputMultiplier: null,
                tokenSide: "input",
                now,
              });
        points.push({ sizeUsd, effectivePricePerShareUsd: quote.effectivePricePerShareUsd });
      } catch (error) {
        if (!(error instanceof NoRouteError)) throw error;
        skipped.push({ sizeUsd, reason: error.message });
      }
    }
    return { points, skipped };
  }

  async function findLookalikes({ query, verifiedMints }: { query: string; verifiedMints: Set<string> }): Promise<Lookalike[]> {
    const needle = query.trim().toLowerCase();
    if (!needle) throw new RangeError("Search query is required");
    const results = await get("/tokens/v2/search", { query: query.trim() }, searchResponseSchema);
    return results
      .filter((token) => !verifiedMints.has(token.id))
      .filter((token) => token.symbol.toLowerCase().includes(needle) || token.name.toLowerCase().includes(needle))
      .map((token) => ({
        mint: token.id,
        symbol: token.symbol,
        name: token.name,
        isVerified: token.isVerified ?? false,
        tags: token.tags ?? [],
      }));
  }

  return { getPrices, getExecutionQuote, buildLadder, findLookalikes };
}

export function sellAmountRaw(
  sizeUsd: number,
  pricePerShareUsd: number,
  multiplier: ScaledUiMultiplier | null,
  decimals: number,
  now: number,
): bigint {
  const shares = sizeUsd / pricePerShareUsd;
  return uiToRaw(shares / activeMultiplier(multiplier, now), decimals);
}

let shared: JupiterClient | null = null;

export function jupiterClient(): JupiterClient {
  shared ??= createJupiterClient({ apiKey: serverEnv().JUPITER_API_KEY });
  return shared;
}
