import { createHmac, randomBytes } from "node:crypto";
import { z } from "zod";
import registry from "@/data/registry.json";
import { bearerToken, privyVerifier, type PrivyVerifier } from "@/lib/auth/privy";
import { sql, type Sql } from "@/lib/db/client";
import type { Asset } from "@/lib/domain/types";
import { createTelegramClient, type TelegramClient } from "@/lib/sources/telegram";
import { clientIp, createIpRateLimiter, type IpRateLimiter } from "@/lib/trade/rate-limit";
import { BodyError, firstIssue, isWalletAddress, readJsonBody } from "@/lib/trade/validate";
import { UNLINKED } from "./bot";
import { alertsConfig, type AlertsConfig } from "./config";
import { esc } from "./format";
import { MAX_FOLLOWS, MAX_THRESHOLD_BPS, MIN_THRESHOLD_BPS } from "./model";
import { describeDirection, shortAddress, type FollowDirection, type QuietHours } from "./personal";
import {
  confirmSetup,
  countSetups,
  createSetup,
  deleteExpiredSetups,
  forgetByUser,
  getPrefsByUser,
  type NewSetup,
  pendingSetup,
  SETUP_TTL_MS,
} from "./prefs-repo";
import { MAX_PENDING_ALERTS, MAX_PENDING_PER_CREATOR } from "./server";
import { applyVerifiedWallet, consumeProof, createProof, NONCE_PATTERN, proofMessage, WALLET_PROOF_TTL_MS, verifyWalletSignature } from "./wallet-proof";

export const PERSONAL_REQUESTS_PER_MINUTE = 20;
export const CONFIRMS_PER_MINUTE = 10;
const NO_STORE = { "cache-control": "no-store" };

export const setupSchema = z.strictObject({
  rwaIds: z.array(z.string().regex(/^[A-Za-z0-9-]{1,100}$/, "rwaIds must be registry ids")).max(MAX_FOLLOWS, `Follow at most ${MAX_FOLLOWS} companies`),
  wallet: z.string().refine(isWalletAddress, "wallet must be a valid Solana wallet address").nullable(),
  thresholdBps: z.number().int("thresholdBps must be whole basis points").min(MIN_THRESHOLD_BPS).max(MAX_THRESHOLD_BPS),
  direction: z.enum(["discount", "premium", "both"]),
  digest: z.boolean(),
  weekend: z.boolean(),
});

export const forgetSchema = z.strictObject({ scope: z.enum(["wallet", "all"]) });
export const confirmSchema = z.strictObject({ code: z.string().regex(/^\d{6}$/, "Enter the 6-digit code the bot sent you") });
export const walletChallengeSchema = z.strictObject({ wallet: z.string().refine(isWalletAddress, "wallet must be a valid Solana wallet address") });
export const walletVerifySchema = z.strictObject({
  nonce: z.string().regex(NONCE_PATTERN, "nonce is invalid"),
  signature: z.string().regex(/^[A-Za-z0-9+/]{86}==$/, "signature must be a base64 ed25519 signature"),
});

export interface SetupResponse {
  link: string;
  expiresAt: number;
}

export type SetupStatus =
  | { status: "none" }
  | { status: "pending"; awaitingCode: boolean; telegram: string | null }
  | {
      status: "linked";
      telegram: string | null;
      followed: string[];
      held: string[];
      wallet: string | null;
      walletVerified: boolean;
      thresholdBps: number;
      direction: FollowDirection;
      digest: boolean;
      weekend: boolean;
      quiet: QuietHours | null;
      timeZone: string;
    };

export interface PersonalDeps {
  db: Sql;
  config: AlertsConfig | null;
  companies: Map<string, string>;
  limiter: IpRateLimiter;
  confirmLimiter: IpRateLimiter;
  verify: PrivyVerifier | null;
  telegram: TelegramClient | null;
  walletsChanged?: () => void;
  now(): number;
  token(): string;
}

function fail(status: number, error: string): Response {
  return Response.json({ error }, { status, headers: NO_STORE });
}

type Auth = { ok: true; user: string } | { ok: false; response: Response };

async function authenticate(request: Request, deps: PersonalDeps): Promise<Auth> {
  if (!deps.verify) return { ok: false, response: fail(503, "Sign-in is not available right now") };
  const token = bearerToken(request.headers);
  if (!token) return { ok: false, response: fail(401, "Sign in to connect Telegram") };
  try {
    const user = await deps.verify(token);
    return user ? { ok: true, user } : { ok: false, response: fail(401, "Your session expired. Sign in again.") };
  } catch {
    console.error("privy verification unavailable");
    return { ok: false, response: fail(503, "Sign-in is not available right now") };
  }
}

export function companyIndex(assets: Asset[]): Map<string, string> {
  return new Map(assets.filter((asset) => asset.referenceSymbol !== null && asset.tokens.length > 0).map((asset) => [asset.rwaId, asset.ticker]));
}

export async function handleCreateSetup(request: Request, deps: PersonalDeps = defaultPersonalDeps()): Promise<Response> {
  if (!deps.config) return fail(503, "Alerts are not available yet");
  const ip = clientIp(request.headers);
  if (!deps.limiter.take(ip)) return fail(429, "Too many requests, slow down");
  const auth = await authenticate(request, deps);
  if (!auth.ok) return auth.response;
  let body: unknown;
  try {
    body = await readJsonBody(request, 4096);
  } catch (error) {
    if (error instanceof BodyError) return fail(error.status, error.message);
    throw error;
  }
  const parsed = setupSchema.safeParse(body);
  if (!parsed.success) return fail(400, firstIssue(parsed.error));
  const rwaIds = [...new Set(parsed.data.rwaIds)];
  if (rwaIds.some((id) => !deps.companies.has(id))) return fail(404, "A company is not in the verified registry");
  if (rwaIds.length === 0 && !parsed.data.wallet) return fail(400, "Pick at least one company or add a wallet");

  const now = deps.now();
  const link = deps.token();
  try {
    const creator = createHmac("sha256", deps.config.webhookSecret).update(`setup:${ip}`).digest("hex");
    await deleteExpiredSetups(deps.db, now);
    const pending = await countSetups(deps.db, creator, now);
    if (pending.mine >= MAX_PENDING_PER_CREATOR) return fail(429, `You have ${MAX_PENDING_PER_CREATOR} setups waiting in Telegram. Open one of those links or wait 10 minutes.`);
    if (pending.total >= MAX_PENDING_ALERTS) return fail(503, "Alerts are busy, retry in a few minutes");
    await createSetup(deps.db, { ...parsed.data, rwaIds }, link, auth.user, creator, now);
  } catch (error) {
    console.error("create alert setup failed:", { name: error instanceof Error ? error.name : "unknown" });
    return fail(503, "Alerts are unavailable right now");
  }
  return Response.json(
    { link: `https://t.me/${deps.config.botUsername}?start=${link}`, expiresAt: now + SETUP_TTL_MS } satisfies SetupResponse,
    { headers: NO_STORE },
  );
}

export async function handleSetupStatus(request: Request, deps: PersonalDeps = defaultPersonalDeps()): Promise<Response> {
  if (!deps.limiter.take(clientIp(request.headers))) return fail(429, "Too many requests, slow down");
  const auth = await authenticate(request, deps);
  if (!auth.ok) return auth.response;
  try {
    const prefs = await getPrefsByUser(deps.db, auth.user);
    const ticker = (id: string) => deps.companies.get(id) ?? id;
    let status: SetupStatus;
    if (prefs) {
      status = {
        status: "linked",
        telegram: prefs.chatName,
        followed: prefs.followed.map(ticker),
        held: prefs.held.map(ticker),
        wallet: prefs.wallet ? shortAddress(prefs.wallet) : null,
        walletVerified: prefs.walletVerified,
        thresholdBps: prefs.thresholdBps,
        direction: prefs.direction,
        digest: prefs.digest,
        weekend: prefs.weekend,
        quiet: prefs.quiet,
        timeZone: prefs.timeZone,
      };
    } else {
      const pending = await pendingSetup(deps.db, auth.user, deps.now());
      status = pending ? { status: "pending", ...pending } : { status: "none" };
    }
    return Response.json(status, { headers: NO_STORE });
  } catch (error) {
    console.error("alert setup status failed:", { name: error instanceof Error ? error.name : "unknown" });
    return fail(503, "Alerts are unavailable right now");
  }
}

export async function handleForget(request: Request, deps: PersonalDeps = defaultPersonalDeps()): Promise<Response> {
  if (!deps.limiter.take(clientIp(request.headers))) return fail(429, "Too many requests, slow down");
  const auth = await authenticate(request, deps);
  if (!auth.ok) return auth.response;
  let body: unknown;
  try {
    body = await readJsonBody(request, 256);
  } catch (error) {
    if (error instanceof BodyError) return fail(error.status, error.message);
    throw error;
  }
  const parsed = forgetSchema.safeParse(body);
  if (!parsed.success) return fail(400, firstIssue(parsed.error));
  try {
    const removed = await forgetByUser(deps.db, auth.user, parsed.data.scope);
    if (removed) deps.walletsChanged?.();
    return Response.json({ removed }, { headers: NO_STORE });
  } catch (error) {
    console.error("alert forget failed:", { name: error instanceof Error ? error.name : "unknown" });
    return fail(503, "Alerts are unavailable right now");
  }
}

function linkedMessage(setup: NewSetup, companies: Map<string, string>): string {
  const lines = ["Linked to your Parallax account. Personal alerts are on."];
  if (setup.rwaIds.length) lines.push(`Following: ${esc(setup.rwaIds.map((id) => companies.get(id) ?? id).join(", "))}`);
  lines.push(`Trigger: ${setup.thresholdBps} bps ${describeDirection(setup.direction)} real, while the market is open.`);
  if (setup.wallet) lines.push(`Wallet ${esc(shortAddress(setup.wallet))} linked, read only. Parallax reads its holdings shortly.`);
  lines.push("/status shows your settings. /stop deletes everything.");
  return lines.join("\n");
}

export async function handleConfirm(request: Request, deps: PersonalDeps = defaultPersonalDeps()): Promise<Response> {
  if (!deps.config) return fail(503, "Alerts are not available yet");
  if (!deps.limiter.take(clientIp(request.headers))) return fail(429, "Too many requests, slow down");
  const auth = await authenticate(request, deps);
  if (!auth.ok) return auth.response;
  if (!deps.confirmLimiter.take(auth.user)) return fail(429, "Too many attempts, wait a minute");
  let body: unknown;
  try {
    body = await readJsonBody(request, 256);
  } catch (error) {
    if (error instanceof BodyError) return fail(error.status, error.message);
    throw error;
  }
  const parsed = confirmSchema.safeParse(body);
  if (!parsed.success) return fail(400, firstIssue(parsed.error));
  let result: Awaited<ReturnType<typeof confirmSetup>>;
  try {
    result = await confirmSetup(deps.db, auth.user, parsed.data.code, deps.config.webhookSecret, deps.now());
  } catch (error) {
    console.error("alert link confirm failed:", { name: error instanceof Error ? error.name : "unknown" });
    return fail(503, "Alerts are unavailable right now");
  }
  switch (result.status) {
    case "none":
      return fail(404, "No Telegram link is waiting for a code. Tap Start in the bot first.");
    case "expired":
      return fail(410, "That code expired. Create a new link.");
    case "locked":
      return fail(429, "Too many wrong codes. Create a new link.");
    case "wrong":
      return fail(400, `Wrong code. ${result.remaining} ${result.remaining === 1 ? "try" : "tries"} left.`);
    case "chat_taken":
      return fail(409, "That Telegram account is already linked to another Parallax account. Send /stop in the bot first.");
    case "linked":
      deps.walletsChanged?.();
      if (deps.telegram) {
        if (result.movedFrom !== null) await deps.telegram.sendMessage(result.movedFrom, UNLINKED).catch(() => undefined);
        await deps.telegram.sendMessage(result.chatId, linkedMessage(result.setup, deps.companies)).catch(() => undefined);
      }
      return Response.json({ linked: true }, { headers: NO_STORE });
  }
}

async function readBody(request: Request, maxBytes: number): Promise<{ ok: true; body: unknown } | { ok: false; response: Response }> {
  try {
    return { ok: true, body: await readJsonBody(request, maxBytes) };
  } catch (error) {
    if (error instanceof BodyError) return { ok: false, response: fail(error.status, error.message) };
    throw error;
  }
}

export async function handleWalletChallenge(request: Request, deps: PersonalDeps = defaultPersonalDeps()): Promise<Response> {
  if (!deps.config) return fail(503, "Alerts are not available yet");
  if (!deps.limiter.take(clientIp(request.headers))) return fail(429, "Too many requests, slow down");
  const auth = await authenticate(request, deps);
  if (!auth.ok) return auth.response;
  if (!deps.confirmLimiter.take(auth.user)) return fail(429, "Too many attempts, wait a minute");
  const read = await readBody(request, 512);
  if (!read.ok) return read.response;
  const parsed = walletChallengeSchema.safeParse(read.body);
  if (!parsed.success) return fail(400, firstIssue(parsed.error));
  const now = deps.now();
  const nonce = deps.token();
  try {
    const prefs = await getPrefsByUser(deps.db, auth.user);
    if (!prefs) return fail(409, "Connect Telegram first, then verify your wallet.");
    const message = proofMessage({
      domain: new URL(deps.config.siteUrl).host,
      wallet: parsed.data.wallet,
      chatId: prefs.chatId,
      account: auth.user,
      nonce,
      issuedAt: now,
      expiresAt: now + WALLET_PROOF_TTL_MS,
    });
    await createProof(deps.db, { privyUserId: auth.user, chatId: prefs.chatId, wallet: parsed.data.wallet, nonce, message, now });
    return Response.json({ nonce, message, expiresAt: now + WALLET_PROOF_TTL_MS }, { headers: NO_STORE });
  } catch (error) {
    console.error("wallet challenge failed:", { name: error instanceof Error ? error.name : "unknown" });
    return fail(503, "Alerts are unavailable right now");
  }
}

export async function handleWalletVerify(request: Request, deps: PersonalDeps = defaultPersonalDeps()): Promise<Response> {
  if (!deps.config) return fail(503, "Alerts are not available yet");
  if (!deps.limiter.take(clientIp(request.headers))) return fail(429, "Too many requests, slow down");
  const auth = await authenticate(request, deps);
  if (!auth.ok) return auth.response;
  if (!deps.confirmLimiter.take(auth.user)) return fail(429, "Too many attempts, wait a minute");
  const read = await readBody(request, 512);
  if (!read.ok) return read.response;
  const parsed = walletVerifySchema.safeParse(read.body);
  if (!parsed.success) return fail(400, firstIssue(parsed.error));
  const now = deps.now();
  try {
    const proof = await consumeProof(deps.db, auth.user, parsed.data.nonce, now);
    if (!proof) return fail(404, "No wallet check is waiting. Start again.");
    if (proof.expired) return fail(410, "That wallet check expired. Start again.");
    if (!verifyWalletSignature(proof.wallet, proof.message, Buffer.from(parsed.data.signature, "base64"))) {
      return fail(400, "The signature does not match this wallet. Start again.");
    }
    if ((await applyVerifiedWallet(deps.db, auth.user, proof.chatId, proof.wallet, now)) === "gone") {
      return fail(404, "Your Telegram link changed. Start again.");
    }
  } catch (error) {
    console.error("wallet verify failed:", { name: error instanceof Error ? error.name : "unknown" });
    return fail(503, "Alerts are unavailable right now");
  }
  deps.walletsChanged?.();
  return Response.json({ verified: true }, { headers: NO_STORE });
}

let shared: PersonalDeps | null = null;

export function defaultPersonalDeps(): PersonalDeps {
  if (shared) return shared;
  const config = alertsConfig();
  shared = {
    db: sql(),
    config,
    companies: companyIndex(registry as Asset[]),
    limiter: createIpRateLimiter({ capacity: PERSONAL_REQUESTS_PER_MINUTE, refillPerMinute: PERSONAL_REQUESTS_PER_MINUTE }),
    confirmLimiter: createIpRateLimiter({ capacity: CONFIRMS_PER_MINUTE, refillPerMinute: CONFIRMS_PER_MINUTE }),
    verify: privyVerifier(),
    telegram: config ? createTelegramClient(config.botToken) : null,
    now: Date.now,
    token: () => randomBytes(32).toString("base64url"),
  };
  return shared;
}
