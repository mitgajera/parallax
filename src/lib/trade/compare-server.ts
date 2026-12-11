import { z } from "zod";
import type { Asset, DriftReason, TokenListing } from "@/lib/domain/types";
import { liveVerdict } from "@/lib/live-verdict";
import { activeMultiplier } from "@/lib/pricing/units";
import { HttpError } from "@/lib/sources/http";
import {
  NoRouteError,
  sellAmountRaw,
  uiToRaw,
  USDC_DECIMALS,
  USDC_MINT,
  type ExecutionQuoteRequest,
  type JupiterClient,
  type PriceResult,
} from "@/lib/sources/jupiter/client";
import { QueueFullError } from "@/lib/sources/rate-limit";
import { MintAccountError } from "@/lib/sources/solana/mint";
import { executionPricePerShare, type CompareRow, type IssuerQuoteInput, rankIssuers } from "./compare";
import { clientIp, createIpRateLimiter, type IpRateLimiter } from "./rate-limit";
import { defaultTradeDeps, type TradeDeps } from "./server";
import { TRADE_MAX_USD, TRADE_MIN_USD, type TradeError, type TradeSide } from "./types";
import { firstIssue } from "./validate";

export const COMPARE_TTL_MS = 30_000;
export const COMPARES_PER_MINUTE = 12;
const COMPARE_CACHE_MAX = 300;
const XSTOCKS_ISSUER = "xStocks";

export interface CompareResponse {
  rwaId: string;
  side: TradeSide;
  sizeUsd: number;
  referencePrice: number | null;
  referenceObservedAt: number | null;
  tradable: boolean;
  driftReason: DriftReason | null;
  observedAt: number;
  rows: CompareRow[];
}

interface CompareResult {
  response: CompareResponse;
  transient: boolean;
}

export interface CompareCache {
  get(key: string, now: number, load: () => Promise<CompareResult>): Promise<CompareResult>;
}

export function createCompareCache(ttlMs = COMPARE_TTL_MS, maxEntries = COMPARE_CACHE_MAX): CompareCache {
  const entries = new Map<string, { at: number; value: Promise<CompareResult> }>();
  return {
    get(key, now, load) {
      const hit = entries.get(key);
      if (hit && now >= hit.at && now - hit.at < ttlMs) return hit.value;
      entries.delete(key);
      if (entries.size >= maxEntries) entries.delete(entries.keys().next().value!);
      const value = load();
      const entry = { at: now, value };
      entries.set(key, entry);
      const drop = () => {
        if (entries.get(key) === entry) entries.delete(key);
      };
      value.then((result) => result.transient && drop(), drop);
      return value;
    },
  };
}

export interface CompareDeps extends Pick<TradeDeps, "registry" | "getReference" | "mintDecimals" | "sessionOpen" | "now"> {
  jupiter: Pick<JupiterClient, "getPrices" | "getExecutionQuote">;
  limiter: IpRateLimiter;
  cache: CompareCache;
}

export const compareQuerySchema = z.strictObject({
  rwaId: z
    .string()
    .min(1)
    .max(100)
    .regex(/^[a-z0-9][a-z0-9-]*$/i, "rwaId has invalid characters"),
  side: z.enum(["buy", "sell"]),
  size: z
    .string()
    .regex(/^\d{1,6}(\.\d{1,2})?$/, "size must be a plain USD amount")
    .transform(Number)
    .refine((value) => value >= TRADE_MIN_USD && value <= TRADE_MAX_USD, `size must be between ${TRADE_MIN_USD} and ${TRADE_MAX_USD}`),
});

const NO_STORE = { "cache-control": "no-store" };

function fail(status: number, error: string): Response {
  return Response.json({ error } satisfies TradeError, { status, headers: NO_STORE });
}

type IssuerResult = IssuerQuoteInput["result"] & { transient?: boolean };

function quoteFailure(error: unknown): IssuerResult {
  if (error instanceof NoRouteError) return { ok: false, reason: "No route at this size" };
  if (error instanceof MintAccountError) return { ok: false, reason: "Token data did not match the chain" };
  if (error instanceof QueueFullError || (error instanceof HttpError && error.status === 429)) {
    return { ok: false, reason: "Quote service busy", transient: true };
  }
  console.error("trade compare quote failed:", { name: error instanceof Error ? error.name : "unknown", status: error instanceof HttpError ? error.status : null });
  return { ok: false, reason: "Quote unavailable", transient: true };
}

async function quoteIssuer(
  deps: CompareDeps,
  token: TokenListing,
  price: PriceResult | undefined,
  usdcUsd: number | null,
  side: TradeSide,
  sizeUsd: number,
  now: number,
): Promise<IssuerResult> {
  if (!price) return { ok: false, reason: "No live price" };
  if (usdcUsd === null) return { ok: false, reason: "USDC price unavailable", transient: true };
  if (token.issuerName === XSTOCKS_ISSUER && price.token.multiplier === null) return { ok: false, reason: "Share multiplier unavailable" };
  try {
    const chainDecimals = await deps.mintDecimals(token.mint).catch((error: unknown) => {
      if (error instanceof MintAccountError) throw error;
      return null;
    });
    const decimals = price.token.decimals;
    if (chainDecimals !== null && chainDecimals !== decimals) return { ok: false, reason: "Token data did not match the chain" };
    const multiplier = price.token.multiplier;
    const request: ExecutionQuoteRequest =
      side === "buy"
        ? {
            inputMint: USDC_MINT,
            outputMint: token.mint,
            amountRaw: uiToRaw(sizeUsd, USDC_DECIMALS),
            inputDecimals: USDC_DECIMALS,
            outputDecimals: decimals,
            inputMultiplier: null,
            outputMultiplier: multiplier,
            tokenSide: "output",
            now,
          }
        : {
            inputMint: token.mint,
            outputMint: USDC_MINT,
            amountRaw: sellAmountRaw(sizeUsd, price.token.pricePerShareUsd, multiplier, decimals, now),
            inputDecimals: decimals,
            outputDecimals: USDC_DECIMALS,
            inputMultiplier: multiplier,
            outputMultiplier: null,
            tokenSide: "input",
            now,
          };
    const quote = await deps.jupiter.getExecutionQuote(request);
    const pricePerShareUsd = executionPricePerShare({
      side,
      inAmountRaw: quote.inAmountRaw,
      outAmountRaw: quote.outAmountRaw,
      tokenDecimals: decimals,
      tokenMultiplier: activeMultiplier(multiplier, now),
      usdcUsd,
    });
    if (pricePerShareUsd === null) return { ok: false, reason: "No route at this size" };
    return { ok: true, pricePerShareUsd, feeBps: quote.feeBps, router: quote.router };
  } catch (error) {
    return quoteFailure(error);
  }
}

async function compareAsset(deps: CompareDeps, asset: Asset, side: TradeSide, sizeUsd: number): Promise<CompareResult> {
  const now = deps.now();
  const prices = await deps.jupiter.getPrices([...asset.tokens.map((token) => token.mint), USDC_MINT], now);
  const usdcPrice = prices.get(USDC_MINT)?.token.pricePerShareUsd;
  const usdcUsd = usdcPrice !== undefined && usdcPrice > 0 ? usdcPrice : null;

  let transient = false;
  const inputs: IssuerQuoteInput[] = [];
  for (const token of asset.tokens) {
    const price = prices.get(token.mint);
    const { transient: retry, ...result } = await quoteIssuer(deps, token, price, usdcUsd, side, sizeUsd, now);
    transient ||= retry === true;
    inputs.push({ mint: token.mint, symbol: token.symbol, issuerName: token.issuerName, liquidityUsd: price?.token.liquidityUsd ?? null, result });
  }

  const observedAt = deps.now();
  const [reference, sessionOpen] = await Promise.all([
    asset.referenceSymbol ? deps.getReference(asset.referenceSymbol).catch(() => null) : null,
    deps.sessionOpen(asset.assetClass, observedAt).catch(() => null),
  ]);
  const usable = reference !== null && Number.isFinite(reference.price) && reference.price > 0 ? reference : null;
  const session = sessionOpen === null ? null : sessionOpen ? "open" : "closed";
  const verdict = usable
    ? liveVerdict(
        { observedAt, referenceObservedAt: usable.observedAt, verdict: "premium", driftReason: null },
        asset.assetClass,
        session === null ? null : { equities: { session }, commodities: { session } },
        observedAt,
      )
    : null;

  return {
    transient,
    response: {
      rwaId: asset.rwaId,
      side,
      sizeUsd,
      referencePrice: usable?.price ?? null,
      referenceObservedAt: usable?.observedAt ?? null,
      tradable: verdict?.verdict === "premium",
      driftReason: verdict?.driftReason ?? null,
      observedAt,
      rows: rankIssuers(side, inputs, usable?.price ?? null),
    },
  };
}

export async function handleCompare(request: Request, deps: CompareDeps = defaultCompareDeps()): Promise<Response> {
  if (!deps.limiter.take(clientIp(request.headers))) return fail(429, "Too many compare requests, slow down");
  const parsed = compareQuerySchema.safeParse(Object.fromEntries(new URL(request.url).searchParams));
  if (!parsed.success) return fail(400, firstIssue(parsed.error));
  const { rwaId, side, size } = parsed.data;
  const asset = deps.registry.find((candidate) => candidate.rwaId === rwaId);
  if (!asset) return fail(404, "Unknown asset");
  if (asset.tokens.length === 0) return fail(404, "No verified tokens for this asset");

  try {
    const result = await deps.cache.get(`${rwaId}|${side}|${size}`, deps.now(), () => compareAsset(deps, asset, side, size));
    return Response.json(result.response, { headers: NO_STORE });
  } catch (error) {
    if (error instanceof QueueFullError || (error instanceof HttpError && error.status === 429)) return fail(429, "Quote service is busy, retry shortly");
    console.error("trade compare failed:", { name: error instanceof Error ? error.name : "unknown", status: error instanceof HttpError ? error.status : null });
    return fail(502, "Quote service is unavailable");
  }
}

let shared: CompareDeps | null = null;

export function defaultCompareDeps(): CompareDeps {
  if (shared) return shared;
  const trade = defaultTradeDeps();
  shared = {
    jupiter: trade.jupiter,
    registry: trade.registry,
    getReference: trade.getReference,
    mintDecimals: trade.mintDecimals,
    sessionOpen: trade.sessionOpen,
    now: trade.now,
    limiter: createIpRateLimiter({ capacity: COMPARES_PER_MINUTE, refillPerMinute: COMPARES_PER_MINUTE }),
    cache: createCompareCache(),
  };
  return shared;
}
