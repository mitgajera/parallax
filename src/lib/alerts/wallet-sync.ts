import type { Sql } from "@/lib/db/client";
import { heliusApiKey, heliusWebhookSecret } from "@/lib/env";
import { createWebhookAdmin, type SyncOutcome, type WebhookAdmin } from "@/lib/sources/helius/webhook-admin";
import { MAX_SYNCED_WALLETS } from "./trade-repo";

export const HELIUS_WEBHOOK_PATH = "/api/helius/webhook";
export const SYNC_MIN_INTERVAL_MS = 30_000;
const SYNC_LOCK_SPACE = 7008;

type Env = Record<string, string | undefined>;

export interface WalletSyncConfig {
  admin: WebhookAdmin;
  webhookUrl: string;
  authHeader: string;
}

export function explicitSiteOrigin(env: Env): string | null {
  const value = env.SITE_URL?.trim();
  if (!value) return null;
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" || url.hostname === "localhost" || url.hostname.endsWith(".localhost")) return null;
    return url.origin;
  } catch {
    return null;
  }
}

// The sync path never falls back to the default site URL, so a misconfigured deploy cannot repoint the production webhook.
export function walletSyncConfig(env: Env = process.env, fetchImpl: typeof fetch = fetch): WalletSyncConfig | null {
  const apiKey = heliusApiKey(env);
  const authHeader = heliusWebhookSecret(env);
  const origin = explicitSiteOrigin(env);
  if (!apiKey || !authHeader || !origin) return null;
  return { admin: createWebhookAdmin(apiKey, fetchImpl), webhookUrl: `${origin}${HELIUS_WEBHOOK_PATH}`, authHeader };
}

export function autoSyncConfig(env: Env = process.env, fetchImpl: typeof fetch = fetch): WalletSyncConfig | null {
  return env.VERCEL_ENV === "production" ? walletSyncConfig(env, fetchImpl) : null;
}

export type SyncResult =
  | { status: "clean" | "busy" | "throttled" }
  | { status: "synced"; outcome: SyncOutcome; dirty: boolean };

interface Claim {
  version: number;
  wallets: string[];
}

async function claim(db: Sql, now: number, force: boolean, ignoreLease: boolean): Promise<Claim | "clean" | "busy" | "throttled"> {
  return db.begin(async (tx) => {
    await tx`SET LOCAL lock_timeout = '2s'`;
    const [{ locked }] = await tx<{ locked: boolean }[]>`SELECT pg_try_advisory_xact_lock(${SYNC_LOCK_SPACE}::int, 0) AS locked`;
    if (!locked) return "busy" as const;
    const [state] = await tx<{ dirty_version: string; synced_version: string; last_attempt_at: Date | null }[]>`
      SELECT dirty_version, synced_version, last_attempt_at FROM helius_webhook_sync WHERE id = 1 FOR UPDATE`;
    if (!state) return "clean" as const;
    if (!force && Number(state.synced_version) >= Number(state.dirty_version)) return "clean" as const;
    if (!ignoreLease && state.last_attempt_at && now - state.last_attempt_at.getTime() < SYNC_MIN_INTERVAL_MS) return "throttled" as const;
    await tx`UPDATE helius_webhook_sync SET last_attempt_at = ${new Date(now)} WHERE id = 1`;
    const rows = await tx<{ wallet: string }[]>`
      SELECT DISTINCT verified_wallet AS wallet FROM alert_chats WHERE verified_wallet IS NOT NULL ORDER BY verified_wallet LIMIT ${MAX_SYNCED_WALLETS}`;
    return { version: Number(state.dirty_version), wallets: rows.map((row) => row.wallet) };
  });
}

// Helius is called outside any transaction. The last_attempt_at lease keeps other instances out for SYNC_MIN_INTERVAL_MS,
// and a change that lands during the call is picked up by one more pass here or by the cron backstop.
export async function syncWalletWebhook(db: Sql, config: WalletSyncConfig, clock: () => number = Date.now, options: { manual?: boolean } = {}): Promise<SyncResult> {
  let last: SyncResult | null = null;
  for (let pass = 0; pass < 2; pass++) {
    const claimed = await claim(db, clock(), options.manual === true || pass > 0, pass > 0);
    if (typeof claimed === "string") return last ?? { status: claimed };
    const outcome = await config.admin.sync({ webhookUrl: config.webhookUrl, authHeader: config.authHeader, addresses: claimed.wallets });
    const [state] = await db<{ dirty_version: string }[]>`
      UPDATE helius_webhook_sync SET synced_version = GREATEST(synced_version, ${claimed.version}) WHERE id = 1 RETURNING dirty_version`;
    const dirty = Number(state?.dirty_version ?? 0) > claimed.version;
    last = { status: "synced", outcome, dirty };
    if (!dirty) return last;
  }
  return last!;
}

export type WalletSyncTrigger = () => Promise<void>;

export function createWalletSyncTrigger(db: Sql, config: WalletSyncConfig | null, clock: () => number = Date.now): WalletSyncTrigger {
  let running: Promise<void> | null = null;
  return function trigger(): Promise<void> {
    if (!config) return Promise.resolve();
    running ??= syncWalletWebhook(db, config, clock)
      .then(() => undefined)
      .catch((error: unknown) => {
        console.error("helius webhook sync failed:", { name: error instanceof Error ? error.name : "unknown" });
      })
      .finally(() => {
        running = null;
      });
    return running;
  };
}
