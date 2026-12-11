import { z } from "zod";
import type { ExecuteResponse, QuoteRequest, QuoteResponse, TradeSide } from "@/lib/trade/types";
import { executeErrorMessage, parseServerDate, quoteErrorMessage } from "./ticket-model";

const legSchema = z.object({
  mint: z.string().min(1),
  symbol: z.string(),
  decimals: z.number().int().nonnegative(),
  amountRaw: z.string().regex(/^\d+$/),
  amountUi: z.number().finite().nonnegative(),
  usd: z.number().finite(),
});

export const quoteResponseSchema = z.object({
  mint: z.string().min(1),
  side: z.enum(["buy", "sell"]),
  sizeUsd: z.number().finite().positive(),
  input: legSchema,
  output: legSchema,
  minOutput: legSchema.nullable(),
  effectivePricePerShareUsd: z.number().finite().positive(),
  referencePrice: z.number().finite().positive().nullable(),
  referenceObservedAt: z.number().finite().nullable(),
  referenceSessionOpen: z.boolean().nullable(),
  vsReferencePct: z.number().finite().nullable(),
  midGapPct: z.number().finite().nullable().optional(),
  feeBps: z.number().finite().nonnegative(),
  router: z.string(),
  observedAt: z.number().finite(),
  expiresAt: z.number().finite(),
  order: z.object({ requestId: z.string().min(1), transaction: z.string().min(1) }).nullable(),
});

export const executeResponseSchema = z.object({
  status: z.enum(["Success", "Failed"]),
  signature: z.string().nullable(),
  error: z.string().nullable(),
  inputAmountRaw: z.string().regex(/^\d{1,30}$/).nullish(),
  outputAmountRaw: z.string().regex(/^\d{1,30}$/).nullish(),
});

const tradeErrorSchema = z.object({ error: z.string() });

export type ApiResult<T> = { ok: true; data: T; serverNow: number | null } | { ok: false; status: number; message: string };

async function readServerMessage(response: Response): Promise<string | null> {
  try {
    const parsed = tradeErrorSchema.safeParse(await response.json());
    return parsed.success ? parsed.data.error.slice(0, 200) : null;
  } catch {
    return null;
  }
}

async function postJson<T>(
  url: string,
  body: unknown,
  schema: z.ZodType<T>,
  errorMessage: (status: number, server: string | null) => string,
  signal?: AbortSignal,
): Promise<ApiResult<T>> {
  let response: Response;
  try {
    response = await fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
      cache: "no-store",
      signal,
    });
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") throw error;
    return { ok: false, status: 0, message: "Network error. Check your connection and try again." };
  }
  if (!response.ok) {
    return { ok: false, status: response.status, message: errorMessage(response.status, await readServerMessage(response)) };
  }
  let json: unknown;
  try {
    json = await response.json();
  } catch {
    return { ok: false, status: 502, message: errorMessage(502, null) };
  }
  const parsed = schema.safeParse(json);
  if (!parsed.success) return { ok: false, status: 502, message: "The server sent a response we could not read. Try again." };
  return { ok: true, data: parsed.data, serverNow: parseServerDate(response.headers.get("date")) };
}

export function requestQuote(request: QuoteRequest, signal?: AbortSignal): Promise<ApiResult<QuoteResponse>> {
  return postJson("/api/trade/quote", request, quoteResponseSchema, quoteErrorMessage, signal);
}

export function requestExecute(requestId: string, signedTransaction: string): Promise<ApiResult<ExecuteResponse>> {
  return postJson("/api/trade/execute", { requestId, signedTransaction }, executeResponseSchema, executeErrorMessage);
}

export const USDC_MINT = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";

export function quoteMatchesRequest(quote: QuoteResponse, request: QuoteRequest): boolean {
  if (quote.mint !== request.mint || quote.side !== request.side || quote.sizeUsd !== request.sizeUsd) return false;
  const [tokenLeg, usdcLeg] = request.side === "buy" ? [quote.output, quote.input] : [quote.input, quote.output];
  if (tokenLeg.mint !== request.mint || usdcLeg.mint !== USDC_MINT) return false;
  if (quote.minOutput && quote.minOutput.mint !== quote.output.mint) return false;
  return request.taker === undefined || quote.order !== null;
}

const compareRowSchema = z.discriminatedUnion("status", [
  z.object({
    status: z.literal("ok"),
    mint: z.string().min(1),
    symbol: z.string(),
    issuerName: z.string(),
    liquidityUsd: z.number().finite().nullable(),
    pricePerShareUsd: z.number().finite().positive(),
    gapPct: z.number().finite().nullable(),
    costVsBestBps: z.number().finite().nonnegative(),
    best: z.boolean(),
    feeBps: z.number().finite().nonnegative(),
    router: z.string(),
  }),
  z.object({
    status: z.literal("error"),
    mint: z.string().min(1),
    symbol: z.string(),
    issuerName: z.string(),
    liquidityUsd: z.number().finite().nullable(),
    reason: z.string().max(200),
  }),
]);

export const compareResponseSchema = z.object({
  rwaId: z.string(),
  side: z.enum(["buy", "sell"]),
  sizeUsd: z.number().finite().positive(),
  referencePrice: z.number().finite().positive().nullable(),
  referenceObservedAt: z.number().finite().nullable(),
  tradable: z.boolean(),
  driftReason: z.enum(["market_closed", "pre_market", "post_market", "stale_reference", "stale_token", "implausible_gap", "foreign_session"]).nullable(),
  observedAt: z.number().finite(),
  rows: z.array(compareRowSchema),
});

export type CompareData = z.infer<typeof compareResponseSchema>;

export function compareErrorMessage(status: number): string {
  if (status === 429) return "Too many comparisons. Wait a few seconds.";
  if (status === 404) return "This asset is not in the verified registry.";
  if (status === 400) return "Enter a valid size.";
  return "Could not compare issuers right now.";
}

export async function requestCompare(request: { rwaId: string; side: TradeSide; sizeUsd: number }, signal?: AbortSignal): Promise<ApiResult<CompareData>> {
  const query = new URLSearchParams({ rwaId: request.rwaId, side: request.side, size: String(request.sizeUsd) });
  let response: Response;
  try {
    response = await fetch(`/api/trade/compare?${query}`, { cache: "no-store", signal });
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") throw error;
    return { ok: false, status: 0, message: "Network error. Check your connection and try again." };
  }
  if (!response.ok) return { ok: false, status: response.status, message: compareErrorMessage(response.status) };
  let json: unknown;
  try {
    json = await response.json();
  } catch {
    return { ok: false, status: 502, message: compareErrorMessage(502) };
  }
  const parsed = compareResponseSchema.safeParse(json);
  if (!parsed.success) return { ok: false, status: 502, message: compareErrorMessage(502) };
  return { ok: true, data: parsed.data, serverNow: parseServerDate(response.headers.get("date")) };
}
