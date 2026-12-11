import registry from "@/data/registry.json";
import { sql } from "@/lib/db/client";
import { getReferences, getState } from "@/lib/db/repo";
import type { Asset, AssetClass, ExecutionQuote, MarketHoliday, TokenListing } from "@/lib/domain/types";
import { sessionFor } from "@/lib/session";
import { activeMultiplier, rawToUiAmount } from "@/lib/pricing/units";
import { serverEnv } from "@/lib/env";
import { eligibilityFromHeaders } from "@/lib/geo";
import { HttpError } from "@/lib/sources/http";
import {
  createJupiterClient,
  JUPITER_KEYED_INTERVAL_MS,
  JUPITER_KEYLESS_INTERVAL_MS,
  NoRouteError,
  OrderUnavailableError,
  sellAmountRaw,
  uiToRaw,
  USDC_DECIMALS,
  USDC_MINT,
  type ExecutionQuoteRequest,
  type JupiterClient,
  type Order,
  type PriceResult,
} from "@/lib/sources/jupiter/client";
import { createRateLimiter, QueueFullError } from "@/lib/sources/rate-limit";
import { createMintDecimalsReader, MintAccountError } from "@/lib/sources/solana/mint";
import { VersionedTransaction } from "@solana/web3.js";
import { type ExpectedSwap, type Inspection, inspectOrderTransaction } from "./inspect";
import { clientIp, createIpRateLimiter, type IpRateLimiter } from "./rate-limit";
import type { ExecuteResponse, QuoteRequest, QuoteResponse, TradeError, TradeLeg } from "./types";
import { BodyError, executeRequestSchema, firstIssue, quoteRequestSchema, readJsonBody } from "./validate";

export const QUOTE_TTL_MS = 30_000;
export const QUOTES_PER_MINUTE = 20;
export const EXECUTES_PER_MINUTE = 5;
export const PRICE_CACHE_TTL_MS = 5_000;
export const UPSTREAM_MAX_QUEUE = 4;
export const UPSTREAM_MAX_WAIT_MS = 5_000;
const XSTOCKS_ISSUER = "xStocks";

export interface TradeDeps {
  jupiter: Pick<JupiterClient, "getPrices" | "getExecutionQuote" | "getOrder" | "execute" | "getHoldings">;
  registry: Asset[];
  getReference(symbol: string): Promise<{ price: number; observedAt: number } | null>;
  mintDecimals(mint: string): Promise<number>;
  sessionOpen(assetClass: AssetClass, now: number): Promise<boolean>;
  priceCache: PriceCache;
  quoteLimiter: IpRateLimiter;
  executeLimiter: IpRateLimiter;
  now(): number;
}

export interface PriceCache {
  get(mint: string, now: number, load: () => Promise<PriceResult | undefined>): Promise<PriceResult | undefined>;
}

export function createPriceCache(ttlMs = PRICE_CACHE_TTL_MS, maxEntries = 500): PriceCache {
  const entries = new Map<string, { at: number; value: Promise<PriceResult | undefined> }>();
  return {
    get(mint, now, load) {
      const hit = entries.get(mint);
      if (hit && now - hit.at < ttlMs && now >= hit.at) return hit.value;
      entries.delete(mint);
      if (entries.size >= maxEntries) entries.delete(entries.keys().next().value!);
      const value = load();
      const entry = { at: now, value };
      entries.set(mint, entry);
      value.then(
        (result) => {
          if (!result && entries.get(mint) === entry) entries.delete(mint);
        },
        () => {
          if (entries.get(mint) === entry) entries.delete(mint);
        },
      );
      return value;
    },
  };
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

export const REGION_RESTRICTED_MESSAGE = "Live trading is not available in your region. Paper mode is still available.";

function liveTradingRefused(headers: Headers): Response | null {
  return eligibilityFromHeaders(headers).status === "restricted" ? fail(451, REGION_RESTRICTED_MESSAGE) : null;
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
  if (error instanceof QueueFullError || (error instanceof HttpError && error.status === 429)) return fail(429, "Quote service is busy, retry shortly");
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

function inspectOrder(base64: string, taker: string, expected: ExpectedSwap): Inspection {
  let transaction: VersionedTransaction;
  try {
    transaction = VersionedTransaction.deserialize(Buffer.from(base64, "base64"));
  } catch {
    console.error("trade quote: order transaction could not be decoded");
    return { ok: false, reason: "undecodable" };
  }
  const inspection = inspectOrderTransaction(transaction, taker, expected);
  if (!inspection.ok) console.error("trade quote: order transaction rejected:", { reason: inspection.reason });
  return inspection;
}

export const LOW_SOL_MESSAGE = "Not enough SOL in this wallet to open a token account for this swap. Add a little SOL and try again.";

// Jupiter still returns an order for an unfunded wallet, sponsoring account rent from its own payer. The inspection
// refuses that transaction; this only turns the refusal into a clear message when the wallet is the likely cause.
async function rejectedOrder(deps: TradeDeps, taker: string, base: ExecutionQuoteRequest, inputSymbol: string, inspection: Inspection): Promise<Response> {
  const holdings = await deps.jupiter.getHoldings(taker).catch(() => null);
  if (holdings && (holdings.get(base.inputMint)?.amountRaw ?? 0n) < BigInt(base.amountRaw)) {
    return fail(422, `Not enough ${inputSymbol} in this wallet for this size`);
  }
  if (!inspection.ok && inspection.code === "sponsored_account") return fail(422, LOW_SOL_MESSAGE);
  return fail(502, "Jupiter returned an unexpected transaction");
}

export async function handleQuote(request: Request, deps: TradeDeps = defaultTradeDeps()): Promise<Response> {
  if (!deps.quoteLimiter.take(clientIp(request.headers))) return fail(429, "Too many quote requests, slow down");
  const parsedBody = await parseBody(request);
  if ("response" in parsedBody) return parsedBody.response;
  const parsed = quoteRequestSchema.safeParse(parsedBody.body);
  if (!parsed.success) return fail(400, firstIssue(parsed.error));
  const input: QuoteRequest = parsed.data;

  if (input.taker) {
    const refused = liveTradingRefused(request.headers);
    if (refused) return refused;
  }

  const listing = listingFor(deps.registry, input.mint);
  if (!listing) return fail(404, "Unknown or unverified token mint");
  const now = deps.now();

  let quote: ExecutionQuote;
  let order: Order | null = null;
  let tokenDecimals: number;
  let tokenMultiplier: number;
  let midPricePerShareUsd: number;
  try {
    const [price, chainDecimals] = await Promise.all([
      deps.priceCache.get(input.mint, now, async () => (await deps.jupiter.getPrices([input.mint], now)).get(input.mint)),
      deps.mintDecimals(input.mint).catch((error: unknown) => {
        if (error instanceof MintAccountError) throw error;
        console.warn("trade quote: mint decimals unavailable:", { name: error instanceof Error ? error.name : "unknown" });
        return null;
      }),
    ]);
    if (!price) return fail(422, "No live price is available for this token");
    if (chainDecimals !== null && chainDecimals !== price.token.decimals) return fail(502, "Token data did not match the chain");
    if (chainDecimals === null && input.taker && input.side === "sell") {
      return fail(503, "Token data could not be verified right now. Try again shortly.");
    }
    if (listing.token.issuerName === XSTOCKS_ISSUER && price.token.multiplier === null) {
      return fail(422, "The share multiplier for this token is unavailable right now");
    }
    tokenDecimals = price.token.decimals;
    tokenMultiplier = activeMultiplier(price.token.multiplier, now);
    midPricePerShareUsd = price.token.pricePerShareUsd;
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
      const inspection = inspectOrder(order.transaction, input.taker, { inputMint: base.inputMint, outputMint: base.outputMint });
      if (!inspection.ok) return await rejectedOrder(deps, input.taker, base, input.side === "buy" ? "USDC" : listing.token.symbol, inspection);
      quote = order;
    } else {
      quote = await deps.jupiter.getExecutionQuote(base);
    }
  } catch (error) {
    if (error instanceof MintAccountError) return fail(502, "Token data did not match the chain");
    return quoteFailure(error);
  }
  const observedAt = deps.now();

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
  const [reference, referenceSessionOpen] = await Promise.all([
    referenceSymbol ? deps.getReference(referenceSymbol).catch(() => null) : null,
    deps.sessionOpen(listing.asset.assetClass, observedAt).catch(() => null),
  ]);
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
    referenceSessionOpen,
    vsReferencePct: usableReference === null ? null : (quote.effectivePricePerShareUsd / usableReference.price - 1) * 100,
    midGapPct: usableReference === null ? null : (midPricePerShareUsd / usableReference.price - 1) * 100,
    feeBps: quote.feeBps,
    router: quote.router,
    observedAt,
    expiresAt: observedAt + QUOTE_TTL_MS,
    order: order ? { requestId: order.requestId, transaction: order.transaction } : null,
  });
}

export async function handleExecute(request: Request, deps: TradeDeps = defaultTradeDeps()): Promise<Response> {
  if (!deps.executeLimiter.take(clientIp(request.headers))) return fail(429, "Too many execute requests, slow down");
  const refused = liveTradingRefused(request.headers);
  if (refused) return refused;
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
      inputAmountRaw: result.status === "Success" ? (result.inputAmountRaw ?? null) : null,
      outputAmountRaw: result.status === "Success" ? (result.outputAmountRaw ?? null) : null,
    });
  } catch (error) {
    console.error("trade execute failed:", { name: error instanceof Error ? error.name : "unknown", status: error instanceof HttpError ? error.status : null });
    return fail(502, "Execution status is unknown. Check your wallet activity before trying again.");
  }
}

let shared: TradeDeps | null = null;

export function defaultTradeDeps(): TradeDeps {
  const apiKey = serverEnv().JUPITER_API_KEY;
  const interval = apiKey ? JUPITER_KEYED_INTERVAL_MS : JUPITER_KEYLESS_INTERVAL_MS;
  const bounds = { maxQueue: UPSTREAM_MAX_QUEUE, maxWaitMs: UPSTREAM_MAX_WAIT_MS };
  shared ??= {
    jupiter: createJupiterClient({
      apiKey,
      rateLimiter: createRateLimiter(interval, Date.now, bounds),
      orderRateLimiter: createRateLimiter(interval, Date.now, bounds),
    }),
    registry: registry as Asset[],
    async getReference(symbol: string) {
      const reference = (await getReferences(sql(), [symbol])).get(symbol);
      return reference ? { price: reference.price, observedAt: reference.observedAt } : null;
    },
    mintDecimals: createMintDecimalsReader(),
    async sessionOpen(assetClass: AssetClass, now: number) {
      const holidays = (await getState<{ holidays: MarketHoliday[] }>(sql(), "holidays"))?.holidays ?? [];
      return sessionFor(assetClass, now, holidays).session === "open";
    },
    priceCache: createPriceCache(),
    quoteLimiter: createIpRateLimiter({ capacity: QUOTES_PER_MINUTE, refillPerMinute: QUOTES_PER_MINUTE }),
    executeLimiter: createIpRateLimiter({ capacity: EXECUTES_PER_MINUTE, refillPerMinute: EXECUTES_PER_MINUTE }),
    now: Date.now,
  };
  return shared;
}
