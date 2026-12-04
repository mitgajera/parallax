import registry from "@/data/registry.json";
import { sql } from "@/lib/db/client";
import { getReferences } from "@/lib/db/repo";
import type { Asset, ExecutionQuote, TokenListing } from "@/lib/domain/types";
import { activeMultiplier, rawToUiAmount } from "@/lib/pricing/units";
import { HttpError } from "@/lib/sources/http";
import {
  jupiterClient,
  NoRouteError,
  OrderUnavailableError,
  sellAmountRaw,
  uiToRaw,
  USDC_DECIMALS,
  USDC_MINT,
  type ExecutionQuoteRequest,
  type JupiterClient,
  type Order,
} from "@/lib/sources/jupiter/client";
import { clientIp, createIpRateLimiter, type IpRateLimiter } from "./rate-limit";
import type { ExecuteResponse, QuoteRequest, QuoteResponse, TradeError, TradeLeg } from "./types";
import { BodyError, executeRequestSchema, firstIssue, quoteRequestSchema, readJsonBody } from "./validate";

export const QUOTE_TTL_MS = 30_000;
export const QUOTES_PER_MINUTE = 20;
export const EXECUTES_PER_MINUTE = 5;

export interface TradeDeps {
  jupiter: Pick<JupiterClient, "getPrices" | "getExecutionQuote" | "getOrder" | "execute">;
  registry: Asset[];
  getReference(symbol: string): Promise<{ price: number; observedAt: number } | null>;
  quoteLimiter: IpRateLimiter;
  executeLimiter: IpRateLimiter;
  now(): number;
}

interface Listing {
  asset: Asset;
  token: TokenListing;
}

const NO_STORE = { "cache-control": "no-store" };

function json<T>(body: T, status = 200): Response {
  return Response.json(body, { status, headers: NO_STORE });
}

function fail(status: number, error: string): Response {
  return json<TradeError>({ error }, status);
}

const indexes = new WeakMap<Asset[], Map<string, Listing>>();

function listingFor(assets: Asset[], mint: string): Listing | null {
  let index = indexes.get(assets);
  if (!index) {
    index = new Map(assets.flatMap((asset) => asset.tokens.map((token) => [token.mint, { asset, token }] as const)));
    indexes.set(assets, index);
  }
  return index.get(mint) ?? null;
}

const ORDER_UNAVAILABLE: Record<string, Record<number, string>> = {
  aggregator: {
    1: "Insufficient input token balance in this wallet",
    2: "Not enough SOL in this wallet for network fees",
    3: "Swap is below the minimum size for a gasless trade",
  },
  jupiterz: {
    1: "Insufficient balance in this wallet to fund the swap",
    2: "This wallet is missing the token account for this swap",
    3: "The quote could not be built into a transaction",
  },
};

export function orderUnavailableMessage(error: OrderUnavailableError): string {
  const table = error.router === "jupiterz" ? ORDER_UNAVAILABLE.jupiterz : ORDER_UNAVAILABLE.aggregator;
  return (error.errorCode !== null ? table[error.errorCode] : undefined) ?? "Jupiter could not build a transaction for this wallet";
}

const EXECUTE_FAILURES: Record<number, string> = {
  [-1]: "The order expired or was not found. Request a new quote.",
  [-2]: "The signed transaction was rejected as invalid.",
  [-3]: "The signed transaction message was invalid.",
  [-1000]: "The transaction failed to land.",
  [-1001]: "The swap failed for an unknown reason.",
  [-1002]: "The transaction was invalid.",
  [-1003]: "The transaction was not fully signed.",
  [-1004]: "The transaction had an invalid block height. Request a new quote.",
  [-1005]: "The transaction expired before landing. Request a new quote.",
  [-2000]: "The transaction failed to land.",
  [-2001]: "The swap failed for an unknown reason.",
  [-2002]: "The swap payload was invalid.",
  [-2003]: "The quote expired. Request a new quote.",
  [-2004]: "The market maker rejected the swap. Request a new quote.",
};

export function executeFailureMessage(code: number): string {
  return EXECUTE_FAILURES[code] ?? "The swap failed.";
}

function quoteFailure(error: unknown): Response {
  if (error instanceof NoRouteError) return fail(422, "No route is available for this token and size");
  if (error instanceof OrderUnavailableError) return fail(422, orderUnavailableMessage(error));
  if (error instanceof HttpError && error.status === 429) return fail(429, "Quote service is busy, retry shortly");
  console.error("trade quote failed:", { name: error instanceof Error ? error.name : "unknown", status: error instanceof HttpError ? error.status : null });
  return fail(502, "Quote service is unavailable");
}

async function parseBody(request: Request): Promise<{ body: unknown } | { response: Response }> {
  try {
    return { body: await readJsonBody(request) };
  } catch (error) {
    if (error instanceof BodyError) return { response: fail(error.status, error.message) };
    throw error;
  }
}

function minOutputRatio(quote: ExecutionQuote): number {
  if (!quote.minOutAmountRaw) return 1;
  const min = Number(BigInt(quote.minOutAmountRaw));
  const out = Number(BigInt(quote.outAmountRaw));
  return out > 0 ? Math.min(1, min / out) : 1;
}

function leg(mint: string, symbol: string, decimals: number, amountRaw: string, multiplier: number, usd: number): TradeLeg {
  return { mint, symbol, decimals, amountRaw, amountUi: rawToUiAmount(amountRaw, decimals, multiplier), usd };
}

export async function handleQuote(request: Request, deps: TradeDeps = defaultTradeDeps()): Promise<Response> {
  if (!deps.quoteLimiter.take(clientIp(request.headers))) return fail(429, "Too many quote requests, slow down");
  const parsedBody = await parseBody(request);
  if ("response" in parsedBody) return parsedBody.response;
  const parsed = quoteRequestSchema.safeParse(parsedBody.body);
  if (!parsed.success) return fail(400, firstIssue(parsed.error));
  const input: QuoteRequest = parsed.data;

  const listing = listingFor(deps.registry, input.mint);
  if (!listing) return fail(404, "Unknown or unverified token mint");
  const now = deps.now();

  let quote: ExecutionQuote;
  let order: Order | null = null;
  let tokenDecimals: number;
  let tokenMultiplier: number;
  try {
    const price = (await deps.jupiter.getPrices([input.mint], now)).get(input.mint);
    if (!price) return fail(422, "No live price is available for this token");
    tokenDecimals = price.token.decimals;
    tokenMultiplier = activeMultiplier(price.token.multiplier, now);
    const base: ExecutionQuoteRequest =
      input.side === "buy"
        ? {
            inputMint: USDC_MINT,
            outputMint: input.mint,
            amountRaw: uiToRaw(input.sizeUsd, USDC_DECIMALS),
            inputDecimals: USDC_DECIMALS,
            outputDecimals: tokenDecimals,
            inputMultiplier: null,
            outputMultiplier: price.token.multiplier,
            tokenSide: "output",
            now,
          }
        : {
            inputMint: input.mint,
            outputMint: USDC_MINT,
            amountRaw: sellAmountRaw(input.sizeUsd, price.token.pricePerShareUsd, price.token.multiplier, tokenDecimals, now),
            inputDecimals: tokenDecimals,
            outputDecimals: USDC_DECIMALS,
            inputMultiplier: price.token.multiplier,
            outputMultiplier: null,
            tokenSide: "input",
            now,
          };
    if (input.taker) {
      order = await deps.jupiter.getOrder({ ...base, taker: input.taker });
      quote = order;
    } else {
      quote = await deps.jupiter.getExecutionQuote(base);
    }
  } catch (error) {
    return quoteFailure(error);
  }

  const symbol = listing.token.symbol;
  const usdcIn = input.side === "buy";
  const inputLeg = usdcIn
    ? leg(USDC_MINT, "USDC", USDC_DECIMALS, quote.inAmountRaw, 1, quote.inUsd)
    : leg(input.mint, symbol, tokenDecimals, quote.inAmountRaw, tokenMultiplier, quote.inUsd);
  const outputLeg = usdcIn
    ? leg(input.mint, symbol, tokenDecimals, quote.outAmountRaw, tokenMultiplier, quote.outUsd)
    : leg(USDC_MINT, "USDC", USDC_DECIMALS, quote.outAmountRaw, 1, quote.outUsd);

  const minOutput =
    quote.minOutAmountRaw && quote.minOutAmountRaw !== "0"
      ? usdcIn
        ? leg(input.mint, symbol, tokenDecimals, quote.minOutAmountRaw, tokenMultiplier, quote.outUsd * minOutputRatio(quote))
        : leg(USDC_MINT, "USDC", USDC_DECIMALS, quote.minOutAmountRaw, 1, quote.outUsd * minOutputRatio(quote))
      : null;

  const referenceSymbol = listing.asset.referenceSymbol;
  const reference = referenceSymbol ? await deps.getReference(referenceSymbol).catch(() => null) : null;
  const usableReference = reference !== null && Number.isFinite(reference.price) && reference.price > 0 ? reference : null;

  return json<QuoteResponse>({
    mint: input.mint,
    side: input.side,
    sizeUsd: input.sizeUsd,
    input: inputLeg,
    output: outputLeg,
    minOutput,
    effectivePricePerShareUsd: quote.effectivePricePerShareUsd,
    referencePrice: usableReference?.price ?? null,
    referenceObservedAt: usableReference?.observedAt ?? null,
    vsReferencePct: usableReference === null ? null : (quote.effectivePricePerShareUsd / usableReference.price - 1) * 100,
    feeBps: quote.feeBps,
    router: quote.router,
    observedAt: quote.observedAt,
    expiresAt: quote.observedAt + QUOTE_TTL_MS,
    order: order ? { requestId: order.requestId, transaction: order.transaction } : null,
  });
}

export async function handleExecute(request: Request, deps: TradeDeps = defaultTradeDeps()): Promise<Response> {
  if (!deps.executeLimiter.take(clientIp(request.headers))) return fail(429, "Too many execute requests, slow down");
  const parsedBody = await parseBody(request);
  if ("response" in parsedBody) return parsedBody.response;
  const parsed = executeRequestSchema.safeParse(parsedBody.body);
  if (!parsed.success) return fail(400, firstIssue(parsed.error));

  try {
    const result = await deps.jupiter.execute(parsed.data);
    return json<ExecuteResponse>({
      status: result.status,
      signature: result.signature,
      error: result.status === "Success" ? null : executeFailureMessage(result.code),
    });
  } catch (error) {
    console.error("trade execute failed:", { name: error instanceof Error ? error.name : "unknown", status: error instanceof HttpError ? error.status : null });
    return fail(502, "Execution status is unknown. Check your wallet activity before trying again.");
  }
}

let shared: TradeDeps | null = null;

export function defaultTradeDeps(): TradeDeps {
  shared ??= {
    jupiter: jupiterClient(),
    registry: registry as Asset[],
    async getReference(symbol: string) {
      const reference = (await getReferences(sql(), [symbol])).get(symbol);
      return reference ? { price: reference.price, observedAt: reference.observedAt } : null;
    },
    quoteLimiter: createIpRateLimiter({ capacity: QUOTES_PER_MINUTE, refillPerMinute: QUOTES_PER_MINUTE }),
    executeLimiter: createIpRateLimiter({ capacity: EXECUTES_PER_MINUTE, refillPerMinute: EXECUTES_PER_MINUTE }),
    now: Date.now,
  };
  return shared;
}
