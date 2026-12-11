import registry from "@/data/registry.json";
import { chooseHeadlineToken } from "@/components/asset/asset-logic";
import { actionBaseUrl, actionError, actionJson, actionPreflight, type ActionTransactionResponse } from "@/lib/actions/spec";
import { buildTradeAction, findListing, parseAccount, parseTradeQuery, restrictedMessage, transactionMessage, walletOnlySigner, type ActionListing } from "@/lib/actions/trade";
import { sql } from "@/lib/db/client";
import type { Asset } from "@/lib/domain/types";
import { eligibilityFromHeaders } from "@/lib/geo";
import { liveVerdict } from "@/lib/live-verdict";
import { getAsset, type AssetTokenView } from "@/lib/queries/asset";
import { getMarketSessions } from "@/lib/queries/session";
import { listedAsOf } from "@/lib/registry/listed";
import { clientIp, createIpRateLimiter } from "@/lib/trade/rate-limit";
import { handleQuote } from "@/lib/trade/server";
import type { QuoteResponse, TradeError } from "@/lib/trade/types";
import { BodyError, readJsonBody } from "@/lib/trade/validate";

export const maxDuration = 30;

const ASSETS = registry as Asset[];
const getLimiter = createIpRateLimiter({ capacity: 60, refillPerMinute: 60 });
const postLimiter = createIpRateLimiter({ capacity: 10, refillPerMinute: 10 });
const FORWARDED_IP_HEADERS = ["x-vercel-forwarded-for", "x-forwarded-for", "x-real-ip"] as const;

type Context = { params: Promise<{ mint: string }> };

async function loadTokens(rwaId: string, now: number): Promise<AssetTokenView[] | null> {
  const db = sql();
  const [found, sessions] = await Promise.all([getAsset(db, rwaId), getMarketSessions(db, now).catch(() => null)]);
  if (!found) return null;
  return found.tokens.map((token) => (token.latest ? { ...token, latest: liveVerdict(token.latest, found.asset.assetClass, sessions, now) } : token));
}

export async function GET(request: Request, context: Context): Promise<Response> {
  if (!getLimiter.take(clientIp(request.headers))) return actionError(429, "Too many requests, slow down");
  const { mint: id } = await context.params;
  if (id.length > 128) return actionError(404, "Unknown or unverified token");

  let listing: ActionListing | null = findListing(ASSETS, id);
  const rwaId = listing?.asset.rwaId ?? ASSETS.find((asset) => asset.rwaId === id)?.rwaId;
  if (!rwaId) return actionError(404, "Unknown or unverified token");

  const now = Date.now();
  let tokens: AssetTokenView[] | null;
  try {
    tokens = await loadTokens(rwaId, now);
  } catch {
    return actionError(503, "Live gap data is unavailable right now");
  }
  if (!listing) {
    const verified = (tokens ?? []).filter((token) => findListing(ASSETS, token.mint));
    const headline = chooseHeadlineToken(verified);
    listing = headline ? findListing(ASSETS, headline.mint) : null;
    if (!listing) return actionError(404, "No live token for this asset yet");
  }
  const mint = listing.token.mint;
  const latest = tokens?.find((token) => token.mint === mint)?.latest ?? null;
  const eligibility = eligibilityFromHeaders(request.headers);

  return actionJson(
    buildTradeAction({
      ...listing,
      baseUrl: actionBaseUrl(request.url),
      latest,
      listedAs: listedAsOf(listing.asset.rwaId),
      restrictedMessage: eligibility.status === "restricted" ? restrictedMessage(eligibility.country) : null,
    }),
  );
}

export async function POST(request: Request, context: Context): Promise<Response> {
  if (!postLimiter.take(clientIp(request.headers))) return actionError(429, "Too many requests, slow down");
  const eligibility = eligibilityFromHeaders(request.headers);
  if (eligibility.status === "restricted") return actionError(451, restrictedMessage(eligibility.country));

  const { mint } = await context.params;
  const listing = findListing(ASSETS, mint);
  if (!listing) return actionError(404, "Unknown or unverified token mint");
  const query = parseTradeQuery(new URL(request.url).searchParams);
  if (!query.ok) return actionError(400, query.message);

  let body: unknown;
  try {
    body = await readJsonBody(request);
  } catch (error) {
    if (error instanceof BodyError) return actionError(error.status, error.message);
    throw error;
  }
  const account = parseAccount(body);
  if (!account.ok) return actionError(400, account.message);

  const headers = new Headers({ "content-type": "application/json" });
  for (const name of FORWARDED_IP_HEADERS) {
    const value = request.headers.get(name);
    if (value) headers.set(name, value);
  }
  const quoteResponse = await handleQuote(
    new Request(new URL("/api/trade/quote", request.url), {
      method: "POST",
      headers,
      body: JSON.stringify({ mint, side: query.value.side, sizeUsd: query.value.amountUsd, taker: account.value }),
    }),
  );
  if (!quoteResponse.ok) {
    const failure = (await quoteResponse.json().catch(() => null)) as TradeError | null;
    return actionError(quoteResponse.status, failure?.error ?? "Could not build this trade");
  }
  const quote = (await quoteResponse.json()) as QuoteResponse;
  if (!quote.order) return actionError(502, "Jupiter did not return a transaction");
  if (!walletOnlySigner(quote.order.transaction, account.value)) {
    return actionError(422, "This route needs a Jupiter co-signer and cannot run from a Blink. Trade it on Parallax instead.");
  }

  return actionJson<ActionTransactionResponse>({ type: "transaction", transaction: quote.order.transaction, message: transactionMessage(quote) });
}

export function OPTIONS(): Response {
  return actionPreflight();
}
