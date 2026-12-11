import { createHmac, randomBytes } from "node:crypto";
import { z } from "zod";
import registry from "@/data/registry.json";
import { sql, type Sql } from "@/lib/db/client";
import type { Asset } from "@/lib/domain/types";
import { clientIp, createIpRateLimiter, type IpRateLimiter } from "@/lib/trade/rate-limit";
import { BodyError, firstIssue, isWalletAddress, readJsonBody } from "@/lib/trade/validate";
import { LINK_TOKEN_PATTERN } from "./bot";
import { alertsConfig, type AlertsConfig } from "./config";
import { MAX_FOLLOWS, MAX_THRESHOLD_BPS, MIN_THRESHOLD_BPS } from "./model";
import { shortAddress, type FollowDirection, type QuietHours } from "./personal";
import { countSetups, createSetup, deleteExpiredSetups, forgetByManageToken, getPrefsByManageToken, hasPendingSetup } from "./prefs-repo";
import { PENDING_TTL_MS } from "./repo";
import { MAX_PENDING_ALERTS, MAX_PENDING_PER_CREATOR } from "./server";

export const PERSONAL_REQUESTS_PER_MINUTE = 20;
export const MANAGE_HEADER = "x-alerts-manage";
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

export interface SetupResponse {
  link: string;
  expiresAt: number;
  manageToken: string;
}

export type SetupStatus =
  | { status: "none" }
  | { status: "pending" }
  | {
      status: "linked";
      followed: string[];
      held: string[];
      wallet: string | null;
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
  now(): number;
  token(): string;
}

function fail(status: number, error: string): Response {
  return Response.json({ error }, { status, headers: NO_STORE });
}

function manageToken(request: Request): string | null {
  const value = request.headers.get(MANAGE_HEADER);
  return value && LINK_TOKEN_PATTERN.test(value) ? value : null;
}

export function companyIndex(assets: Asset[]): Map<string, string> {
  return new Map(assets.filter((asset) => asset.referenceSymbol !== null && asset.tokens.length > 0).map((asset) => [asset.rwaId, asset.ticker]));
}

export async function handleCreateSetup(request: Request, deps: PersonalDeps = defaultPersonalDeps()): Promise<Response> {
  if (!deps.config) return fail(503, "Alerts are not available yet");
  const ip = clientIp(request.headers);
  if (!deps.limiter.take(ip)) return fail(429, "Too many requests, slow down");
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
  const manage = deps.token();
  try {
    const creator = createHmac("sha256", deps.config.webhookSecret).update(`setup:${ip}`).digest("hex");
    await deleteExpiredSetups(deps.db, now);
    const pending = await countSetups(deps.db, creator, now);
    if (pending.mine >= MAX_PENDING_PER_CREATOR) return fail(429, `You have ${MAX_PENDING_PER_CREATOR} setups waiting in Telegram. Open one of those links or wait 30 minutes.`);
    if (pending.total >= MAX_PENDING_ALERTS) return fail(503, "Alerts are busy, retry in a few minutes");
    await createSetup(deps.db, { ...parsed.data, rwaIds }, link, manage, creator, now);
  } catch (error) {
    console.error("create alert setup failed:", { name: error instanceof Error ? error.name : "unknown" });
    return fail(503, "Alerts are unavailable right now");
  }
  return Response.json(
    { link: `https://t.me/${deps.config.botUsername}?start=${link}`, expiresAt: now + PENDING_TTL_MS, manageToken: manage } satisfies SetupResponse,
    { headers: NO_STORE },
  );
}

export async function handleSetupStatus(request: Request, deps: PersonalDeps = defaultPersonalDeps()): Promise<Response> {
  if (!deps.limiter.take(clientIp(request.headers))) return fail(429, "Too many requests, slow down");
  const token = manageToken(request);
  if (!token) return fail(400, "Missing or invalid manage token");
  try {
    const prefs = await getPrefsByManageToken(deps.db, token);
    const ticker = (id: string) => deps.companies.get(id) ?? id;
    let status: SetupStatus;
    if (prefs) {
      status = {
        status: "linked",
        followed: prefs.followed.map(ticker),
        held: prefs.held.map(ticker),
        wallet: prefs.wallet ? shortAddress(prefs.wallet) : null,
        thresholdBps: prefs.thresholdBps,
        direction: prefs.direction,
        digest: prefs.digest,
        weekend: prefs.weekend,
        quiet: prefs.quiet,
        timeZone: prefs.timeZone,
      };
    } else {
      status = (await hasPendingSetup(deps.db, token, deps.now())) ? { status: "pending" } : { status: "none" };
    }
    return Response.json(status, { headers: NO_STORE });
  } catch (error) {
    console.error("alert setup status failed:", { name: error instanceof Error ? error.name : "unknown" });
    return fail(503, "Alerts are unavailable right now");
  }
}

export async function handleForget(request: Request, deps: PersonalDeps = defaultPersonalDeps()): Promise<Response> {
  if (!deps.limiter.take(clientIp(request.headers))) return fail(429, "Too many requests, slow down");
  const token = manageToken(request);
  if (!token) return fail(400, "Missing or invalid manage token");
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
    const removed = await forgetByManageToken(deps.db, token, parsed.data.scope);
    return Response.json({ removed }, { headers: NO_STORE });
  } catch (error) {
    console.error("alert forget failed:", { name: error instanceof Error ? error.name : "unknown" });
    return fail(503, "Alerts are unavailable right now");
  }
}

let shared: PersonalDeps | null = null;

export function defaultPersonalDeps(): PersonalDeps {
  shared ??= {
    db: sql(),
    config: alertsConfig(),
    companies: companyIndex(registry as Asset[]),
    limiter: createIpRateLimiter({ capacity: PERSONAL_REQUESTS_PER_MINUTE, refillPerMinute: PERSONAL_REQUESTS_PER_MINUTE }),
    now: Date.now,
    token: () => randomBytes(32).toString("base64url"),
  };
  return shared;
}
