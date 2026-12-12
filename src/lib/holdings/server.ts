import { z } from "zod";
import registry from "@/data/registry.json";
import { sql } from "@/lib/db/client";
import type { Asset } from "@/lib/domain/types";
import { heliusApiKey, serverEnv } from "@/lib/env";
import { getLatestSnapshots } from "@/lib/queries/holdings";
import { createHeliusClient, type HeliusClient } from "@/lib/sources/helius/client";
import { HttpError } from "@/lib/sources/http";
import { createJupiterClient, JUPITER_KEYED_INTERVAL_MS, JUPITER_KEYLESS_INTERVAL_MS, type JupiterClient } from "@/lib/sources/jupiter/client";
import { createRateLimiter, QueueFullError } from "@/lib/sources/rate-limit";
import { clientIp, createIpRateLimiter, type IpRateLimiter } from "@/lib/trade/rate-limit";
import { BodyError, firstIssue, isWalletAddress, readJsonBody } from "@/lib/trade/validate";
import { MAX_MARK_MINTS } from "./limits";
import { buildHoldings, buildMarks, indexRegistry, unknownMints, type HeldBalance, type Holdings, type LatestTokenSnapshot, type MarkedToken, type RegistryIndex } from "./model";

export const HOLDINGS_PER_MINUTE = 10;
export const MAX_LOOKUP_MINTS = 300;
export const JUPITER_FALLBACK_AFTER_MS = 6_000;
export const HELIUS_FALLBACKS_PER_MINUTE = 30;
const MINT = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
const NO_STORE = { "cache-control": "no-store" };

export const holdingsRequestSchema = z.strictObject({
  owner: z.string().refine(isWalletAddress, "owner must be a valid Solana wallet address"),
  marks: z.array(z.string().regex(MINT, "marks must be mint addresses")).max(MAX_MARK_MINTS).optional(),
});

export interface HoldingsResponse extends Holdings {
  owner: string;
  impostorCheck: "complete" | "partial" | "unavailable";
  balanceSource: BalanceSource;
  balancesComplete: boolean;
  marks: MarkedToken[];
  observedAt: number;
}

export interface HoldingsDeps {
  jupiter: Pick<JupiterClient, "getHoldings" | "getTokenInfo">;
  helius?: Pick<HeliusClient, "getFungibleBalances"> | null;
  fallbackAfterMs?: number;
  heliusLimiter?: IpRateLimiter;
  index: RegistryIndex;
  latestSnapshots(mints: string[], now: number): Promise<Map<string, LatestTokenSnapshot>>;
  limiter: IpRateLimiter;
  now(): number;
}

function json(body: unknown, status = 200): Response {
  return Response.json(body, { status, headers: NO_STORE });
}

function fail(status: number, error: string): Response {
  return json({ error }, status);
}

function upstreamFailure(error: unknown): Response {
  if (error instanceof QueueFullError || (error instanceof HttpError && error.status === 429)) return fail(429, "Wallet lookup is busy, retry shortly");
  console.error("holdings failed:", { name: error instanceof Error ? error.name : "unknown", status: error instanceof HttpError ? error.status : null });
  return fail(502, "Wallet lookup is unavailable right now");
}

export type BalanceSource = "jupiter" | "helius";

export interface WalletBalances {
  balances: HeldBalance[];
  source: BalanceSource;
  complete: boolean;
}

class JupiterTimeout extends Error {
  constructor() {
    super("Jupiter holdings timed out");
    this.name = "JupiterTimeout";
  }
}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new JupiterTimeout()), ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

// Jupiter stays the primary source. Helius DAS is only a fallback, and only when a key is configured.
function isBusy(error: unknown): boolean {
  return error instanceof QueueFullError || (error instanceof HttpError && error.status === 429);
}

// Busy means our own Jupiter budget is spent. Falling back then would only move the load onto Helius.
export async function readWalletBalances(deps: Pick<HoldingsDeps, "jupiter" | "helius" | "fallbackAfterMs" | "heliusLimiter">, owner: string): Promise<WalletBalances> {
  if (!deps.helius) return { balances: [...(await deps.jupiter.getHoldings(owner)).values()], source: "jupiter", complete: true };
  try {
    const held = await withTimeout(deps.jupiter.getHoldings(owner), deps.fallbackAfterMs ?? JUPITER_FALLBACK_AFTER_MS);
    return { balances: [...held.values()], source: "jupiter", complete: true };
  } catch (jupiterError) {
    if (isBusy(jupiterError) || (deps.heliusLimiter && !deps.heliusLimiter.take("helius"))) throw jupiterError;
    try {
      const fallback = await deps.helius.getFungibleBalances(owner);
      return { balances: [...fallback.balances.values()], source: "helius", complete: fallback.complete };
    } catch (heliusError) {
      console.error("holdings fallback failed:", { name: heliusError instanceof Error ? heliusError.name : "unknown" });
      throw jupiterError instanceof JupiterTimeout ? heliusError : jupiterError;
    }
  }
}

export async function handleHoldings(request: Request, deps: HoldingsDeps = defaultHoldingsDeps()): Promise<Response> {
  if (!deps.limiter.take(clientIp(request.headers))) return fail(429, "Too many wallet lookups, slow down");
  let body: unknown;
  try {
    body = await readJsonBody(request, 4096);
  } catch (error) {
    if (error instanceof BodyError) return fail(error.status, error.message);
    throw error;
  }
  const parsed = holdingsRequestSchema.safeParse(body);
  if (!parsed.success) return fail(400, firstIssue(parsed.error));
  const { owner } = parsed.data;
  const markMints = [...new Set(parsed.data.marks ?? [])].filter((mint) => deps.index.byMint.has(mint));
  const now = deps.now();

  let wallet: WalletBalances;
  try {
    wallet = await readWalletBalances(deps, owner);
  } catch (error) {
    return upstreamFailure(error);
  }
  const { balances } = wallet;

  const lookup = unknownMints(balances, deps.index, MAX_LOOKUP_MINTS);
  const totalUnknown = unknownMints(balances, deps.index, Infinity).length;
  const verifiedMints = balances.filter((balance) => deps.index.byMint.has(balance.mint)).map((balance) => balance.mint);
  const priceMints = [...verifiedMints, ...markMints.filter((mint) => !verifiedMints.includes(mint))];

  const [tokenInfo, snapshots] = await Promise.all([
    lookup.length === 0 ? Promise.resolve(new Map()) : deps.jupiter.getTokenInfo(lookup).catch(() => null),
    deps.latestSnapshots(priceMints, now).catch(() => null),
  ]);
  if (snapshots === null) return fail(503, "Prices are unavailable right now, retry shortly");

  const holdings = buildHoldings({ balances, index: deps.index, snapshots, tokenInfo: tokenInfo ?? new Map(), now });
  const impostorCheck = tokenInfo === null ? "unavailable" : totalUnknown > lookup.length ? "partial" : "complete";
  const marks = buildMarks(markMints, deps.index, snapshots, now);
  return json({ ...holdings, owner, impostorCheck, balanceSource: wallet.source, balancesComplete: wallet.complete, marks, observedAt: now } satisfies HoldingsResponse);
}

let shared: HoldingsDeps | null = null;

export function defaultHoldingsDeps(): HoldingsDeps {
  if (shared) return shared;
  const apiKey = serverEnv().JUPITER_API_KEY;
  const interval = apiKey ? JUPITER_KEYED_INTERVAL_MS : JUPITER_KEYLESS_INTERVAL_MS;
  const heliusKey = heliusApiKey();
  shared = {
    jupiter: createJupiterClient({ apiKey, walletRateLimiter: createRateLimiter(interval, Date.now, { maxQueue: 4, maxWaitMs: 5_000 }) }),
    helius: heliusKey ? createHeliusClient({ apiKey: heliusKey }) : null,
    heliusLimiter: createIpRateLimiter({ capacity: HELIUS_FALLBACKS_PER_MINUTE, refillPerMinute: HELIUS_FALLBACKS_PER_MINUTE }),
    index: indexRegistry(registry as Asset[]),
    latestSnapshots: (mints, now) => getLatestSnapshots(sql(), mints, now),
    limiter: createIpRateLimiter({ capacity: HOLDINGS_PER_MINUTE, refillPerMinute: HOLDINGS_PER_MINUTE }),
    now: Date.now,
  };
  return shared;
}
