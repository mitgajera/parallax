import { z } from "zod";
import type { ExecutionQuote, LadderPoint, ScaledUiMultiplier, TokenQuote } from "@/lib/domain/types";
import { serverEnv } from "@/lib/env";
import { activeMultiplier, rawToUiAmount } from "@/lib/pricing/units";
import { fetchJson, HttpError } from "@/lib/sources/http";
import { createRateLimiter, type RateLimiter } from "@/lib/sources/rate-limit";
import {
  executeResponseSchema,
  holdingsResponseSchema,
  orderErrorSchema,
  orderSchema,
  priceEntrySchema,
  priceResponseSchema,
  searchResponseSchema,
  taggedTokensSchema,
  takerOrderSchema,
} from "./schemas";

export const JUPITER_BASE_URL = "https://api.jup.ag";
export const JUPITER_KEYLESS_INTERVAL_MS = 2100;
export const JUPITER_KEYED_INTERVAL_MS = 1100;
export const PRICE_BATCH_SIZE = 50;
export const TOKEN_INFO_BATCH_SIZE = 100;
export const USDC_MINT = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
export const USDC_DECIMALS = 6;
export const EXECUTE_INTERVAL_MS = 100;
export const EXECUTE_TIMEOUT_MS = 45_000;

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

export interface OrderRequest extends ExecutionQuoteRequest {
  taker: string;
}

export interface Order extends ExecutionQuote {
  requestId: string;
  transaction: string;
}

export interface ExecuteInput {
  signedTransaction: string;
  requestId: string;
}

export interface ExecuteResult {
  status: "Success" | "Failed";
  signature: string | null;
  code: number;
  inputAmountRaw?: string | null;
  outputAmountRaw?: string | null;
}

export interface LadderResult {
  points: LadderPoint[];
  routers: string[];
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
  getOrder(request: OrderRequest): Promise<Order>;
  execute(input: ExecuteInput): Promise<ExecuteResult>;
  buildLadder(request: LadderRequest): Promise<LadderResult>;
  findLookalikes(input: { query: string; verifiedMints: Set<string> }): Promise<Lookalike[]>;
  getHoldings(owner: string): Promise<Map<string, WalletBalance>>;
  getTokenInfo(mints: string[]): Promise<Map<string, TokenInfo>>;
  listTaggedTokens(tag: string): Promise<TaggedToken[]>;
}

export interface TaggedToken {
  mint: string;
  symbol: string;
  name: string;
  tags: string[];
  isVerified: boolean;
  liquidityUsd: number | null;
  dev: string | null;
}

export interface WalletBalance {
  mint: string;
  amountRaw: bigint;
  decimals: number;
}

export interface TokenInfo {
  mint: string;
  symbol: string;
  name: string;
  isVerified: boolean;
}

export interface JupiterClientOptions {
  apiKey?: string;
  fetchImpl?: typeof fetch;
  rateLimiter?: RateLimiter;
  orderRateLimiter?: RateLimiter;
  executeRateLimiter?: RateLimiter;
  walletRateLimiter?: RateLimiter;
}

export class NoRouteError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "NoRouteError";
  }
}

export class OrderUnavailableError extends Error {
  constructor(
    readonly errorCode: number | null,
    readonly router: string,
  ) {
    super(`Jupiter could not build a transaction (router ${router}, code ${errorCode ?? "none"})`);
    this.name = "OrderUnavailableError";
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
  const interval = apiKey ? JUPITER_KEYED_INTERVAL_MS : JUPITER_KEYLESS_INTERVAL_MS;
  const rateLimiter = options.rateLimiter ?? createRateLimiter(interval);
  const orderRateLimiter = options.orderRateLimiter ?? createRateLimiter(interval);
  const executeRateLimiter = options.executeRateLimiter ?? createRateLimiter(EXECUTE_INTERVAL_MS);
  const limiters = { wallet: options.walletRateLimiter ?? createRateLimiter(interval) };
  const headers: Record<string, string> = apiKey ? { "x-api-key": apiKey } : {};

  function get<S extends z.ZodType>(path: string, params: Record<string, string>, schema: S, limiter = rateLimiter): Promise<z.infer<S>> {
    const query = Object.entries(params)
      .map(([key, value]) => `${key}=${key === "ids" ? value : encodeURIComponent(value)}`)
      .join("&");
    return limiter.schedule(() => fetchJson(`${JUPITER_BASE_URL}${path}?${query}`, { schema, fetchImpl, headers }));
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

  type PricedOrder = Pick<
    z.infer<typeof takerOrderSchema>,
    "inputMint" | "outputMint" | "inAmount" | "outAmount" | "otherAmountThreshold" | "inUsdValue" | "outUsdValue" | "feeBps" | "router"
  >;

  function assertQuoteRequest(request: ExecutionQuoteRequest): bigint {
    assertMint(request.inputMint);
    assertMint(request.outputMint);
    const amountRaw = BigInt(request.amountRaw);
    if (amountRaw <= 0n) throw new RangeError("Quote amount must be positive");
    return amountRaw;
  }

  async function fetchOrder<S extends z.ZodType>(
    request: ExecutionQuoteRequest,
    params: Record<string, string>,
    schema: S,
  ): Promise<z.infer<S>> {
    const { inputMint, outputMint } = request;
    try {
      return await get("/swap/v2/order", { inputMint, outputMint, ...params }, schema, orderRateLimiter);
    } catch (error) {
      if (error instanceof HttpError && error.status >= 400 && error.status < 500 && error.status !== 429) {
        throw new NoRouteError(`No route for ${inputMint} to ${outputMint} (HTTP ${error.status})`);
      }
      throw error;
    }
  }

  function noRouteFrom(request: ExecutionQuoteRequest, body: z.infer<typeof orderErrorSchema>): NoRouteError {
    const reason = body.errorCode ?? body.error ?? body.errorMessage;
    return new NoRouteError(`No route for ${request.inputMint} to ${request.outputMint}: ${reason}`);
  }

  function toExecutionQuote(order: PricedOrder, request: ExecutionQuoteRequest, amountRaw: bigint): ExecutionQuote {
    const { inputMint, outputMint, tokenSide, now } = request;
    if (order.inputMint !== inputMint || order.outputMint !== outputMint) {
      throw new Error("Jupiter order returned mismatched mints");
    }
    if (BigInt(order.inAmount) !== amountRaw) throw new Error("Jupiter order returned a different input amount");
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
      minOutAmountRaw: order.otherAmountThreshold ?? null,
      inUsd: order.inUsdValue,
      outUsd: order.outUsdValue,
      effectivePricePerShareUsd: usd / shares,
      feeBps: order.feeBps,
      router: order.router,
      observedAt: now,
    };
  }

  async function getExecutionQuote(request: ExecutionQuoteRequest): Promise<ExecutionQuote> {
    const amountRaw = assertQuoteRequest(request);
    const order = await fetchOrder(request, { amount: amountRaw.toString() }, orderSchema);
    if (!("outAmount" in order)) throw noRouteFrom(request, order);
    return toExecutionQuote(order, request, amountRaw);
  }

  async function getOrder(request: OrderRequest): Promise<Order> {
    const amountRaw = assertQuoteRequest(request);
    assertMint(request.taker);
    const order = await fetchOrder(
      request,
      { amount: amountRaw.toString(), taker: request.taker },
      z.union([takerOrderSchema, orderErrorSchema]),
    );
    if (!("outAmount" in order)) throw noRouteFrom(request, order);
    const quote = toExecutionQuote(order, request, amountRaw);
    if (order.taker && order.taker !== request.taker) throw new Error("Jupiter order returned a different taker");
    if (!order.transaction) {
      const code = order.errorCode === null || order.errorCode === undefined ? Number.NaN : Number(order.errorCode);
      throw new OrderUnavailableError(Number.isFinite(code) ? code : null, order.router);
    }
    return { ...quote, requestId: order.requestId, transaction: order.transaction };
  }

  async function execute({ signedTransaction, requestId }: ExecuteInput): Promise<ExecuteResult> {
    if (!signedTransaction || !requestId) throw new RangeError("signedTransaction and requestId are required");
    const endpoint = "api.jup.ag/swap/v2/execute";
    return executeRateLimiter.schedule(async () => {
      let response: Response;
      try {
        response = await (fetchImpl ?? fetch)(`${JUPITER_BASE_URL}/swap/v2/execute`, {
          method: "POST",
          headers: { accept: "application/json", "content-type": "application/json", ...headers },
          body: JSON.stringify({ signedTransaction, requestId }),
          signal: AbortSignal.timeout(EXECUTE_TIMEOUT_MS),
        });
      } catch (error) {
        throw new HttpError(0, endpoint, `Request to ${endpoint} failed: ${(error as Error).name}`);
      }
      const body: unknown = await response.json().catch(() => null);
      const parsed = executeResponseSchema.safeParse(body);
      if (!parsed.success) {
        throw new HttpError(response.status, endpoint, `Request to ${endpoint} returned ${response.status} with an unexpected body`);
      }
      return {
        status: parsed.data.status,
        signature: parsed.data.signature || null,
        code: parsed.data.code,
        inputAmountRaw: parsed.data.inputAmountResult ?? null,
        outputAmountRaw: parsed.data.outputAmountResult ?? null,
      };
    });
  }

  async function buildLadder(request: LadderRequest): Promise<LadderResult> {
    const { tokenMint, tokenDecimals, tokenMultiplier, tokenPricePerShareUsd, side, sizesUsd, now } = request;
    if (!(tokenPricePerShareUsd > 0)) throw new RangeError("Token price per share must be positive");
    const points: LadderPoint[] = [];
    const routers = new Set<string>();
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
        routers.add(quote.router);
      } catch (error) {
        if (!(error instanceof NoRouteError)) throw error;
        skipped.push({ sizeUsd, reason: error.message });
      }
    }
    return { points, routers: [...routers], skipped };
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

  async function getHoldings(owner: string): Promise<Map<string, WalletBalance>> {
    assertMint(owner);
    const response = await limiters.wallet.schedule(() =>
      fetchJson(`${JUPITER_BASE_URL}/ultra/v1/holdings/${owner}`, { schema: holdingsResponseSchema, fetchImpl, headers }),
    );
    const balances = new Map<string, WalletBalance>();
    for (const [mint, accounts] of Object.entries(response.tokens)) {
      if (!MINT_PATTERN.test(mint) || accounts.length === 0) continue;
      const decimals = accounts[0].decimals;
      if (accounts.some((account) => account.decimals !== decimals)) continue;
      const amountRaw = accounts.reduce((sum, account) => sum + BigInt(account.amount), 0n);
      if (amountRaw > 0n) balances.set(mint, { mint, amountRaw, decimals });
    }
    return balances;
  }

  async function getTokenInfo(mints: string[]): Promise<Map<string, TokenInfo>> {
    const unique = [...new Set(mints)];
    unique.forEach(assertMint);
    const result = new Map<string, TokenInfo>();
    for (let i = 0; i < unique.length; i += TOKEN_INFO_BATCH_SIZE) {
      const batch = unique.slice(i, i + TOKEN_INFO_BATCH_SIZE);
      const tokens = await get("/tokens/v2/search", { query: batch.join(",") }, searchResponseSchema, limiters.wallet);
      const wanted = new Set(batch);
      for (const token of tokens) {
        if (!wanted.has(token.id)) continue;
        result.set(token.id, { mint: token.id, symbol: token.symbol, name: token.name, isVerified: token.isVerified ?? false });
      }
    }
    return result;
  }

  async function listTaggedTokens(tag: string): Promise<TaggedToken[]> {
    if (!/^[a-z0-9-]{1,40}$/.test(tag)) throw new RangeError("Invalid tag");
    const tokens = await get("/tokens/v2/tag", { query: tag }, taggedTokensSchema, limiters.wallet);
    return tokens
      .filter((token) => MINT_PATTERN.test(token.id))
      .map((token) => ({
        mint: token.id,
        symbol: token.symbol,
        name: token.name,
        tags: token.tags ?? [],
        isVerified: token.isVerified ?? false,
        liquidityUsd: token.liquidity ?? null,
        dev: token.dev ?? null,
      }));
  }

  return { getPrices, getExecutionQuote, getOrder, execute, buildLadder, findLookalikes, getHoldings, getTokenInfo, listTaggedTokens };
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
