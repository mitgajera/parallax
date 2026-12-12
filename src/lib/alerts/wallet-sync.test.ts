import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { connectTestDb } from "@/lib/db/test-db";
import type { Asset } from "@/lib/domain/types";
import type { SyncOutcome, WebhookAdmin, WebhookTarget } from "@/lib/sources/helius/webhook-admin";
import type { TelegramBotClient } from "@/lib/sources/telegram";
import { createIpRateLimiter } from "@/lib/trade/rate-limit";
import { respond, type BotDeps } from "./bot";
import { subjectIndex } from "./run";
import { autoSyncConfig, createWalletSyncTrigger, HELIUS_WEBHOOK_PATH, SYNC_MIN_INTERVAL_MS, syncWalletWebhook, walletSyncConfig, type WalletSyncConfig } from "./wallet-sync";

const KEY = "00000000-1111-2222-3333-444444444444";
const SECRET = "w".repeat(40);
const A = "9WzDXwBbmkg8ZTbNMqUxvQRAyrZzDsGYdLVL9zYtAWWM";
const B = "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263";
const NOW = Date.parse("2026-12-09T16:00:00Z");
const FULL = { HELIUS_API_KEY: KEY, HELIUS_WEBHOOK_SECRET: SECRET, SITE_URL: "https://parallax.example/x" };

describe("walletSyncConfig", () => {
  it("needs the key, the secret and an explicit public https SITE_URL, with no default", () => {
    expect(walletSyncConfig({})).toBeNull();
    expect(walletSyncConfig({ HELIUS_API_KEY: KEY, HELIUS_WEBHOOK_SECRET: SECRET })).toBeNull();
    expect(walletSyncConfig({ ...FULL, SITE_URL: "" })).toBeNull();
    expect(walletSyncConfig({ ...FULL, SITE_URL: "http://parallax.example" })).toBeNull();
    expect(walletSyncConfig({ ...FULL, SITE_URL: "https://localhost:3000" })).toBeNull();
    expect(walletSyncConfig({ ...FULL, SITE_URL: "not a url" })).toBeNull();
    expect(walletSyncConfig({ ...FULL, HELIUS_WEBHOOK_SECRET: "short" })).toBeNull();
    expect(walletSyncConfig(FULL)).toMatchObject({ webhookUrl: `https://parallax.example${HELIUS_WEBHOOK_PATH}`, authHeader: SECRET });
  });

  it("only auto-syncs on the production deployment", () => {
    expect(autoSyncConfig(FULL)).toBeNull();
    expect(autoSyncConfig({ ...FULL, VERCEL_ENV: "preview" })).toBeNull();
    expect(autoSyncConfig({ ...FULL, VERCEL_ENV: "development" })).toBeNull();
    expect(autoSyncConfig({ ...FULL, VERCEL_ENV: "production", SITE_URL: undefined })).toBeNull();
    expect(autoSyncConfig({ ...FULL, VERCEL_ENV: "production" })).not.toBeNull();
  });
});

function fakeAdmin(impl?: (target: WebhookTarget) => Promise<SyncOutcome>): WebhookAdmin & { targets: WebhookTarget[] } {
  const targets: WebhookTarget[] = [];
  return {
    targets,
    list: vi.fn(async () => []),
    get: vi.fn(async () => {
      throw new Error("unused");
    }),
    sync: vi.fn(async (target: WebhookTarget) => {
      targets.push(target);
      return impl ? impl(target) : { action: "updated" as const, webhookId: "id", addresses: target.addresses.length };
    }),
  };
}

const db = await connectTestDb("test_wallet_sync");

describe.runIf(db)("helius wallet webhook sync (requires local Postgres: pnpm db:up)", () => {
  const conn = db!;
  const config = (admin: WebhookAdmin): WalletSyncConfig => ({ admin, webhookUrl: "https://parallax.example/api/helius/webhook", authHeader: SECRET });
  const state = async () => (await conn<{ dirty: number; synced: number }[]>`SELECT dirty_version::int AS dirty, synced_version::int AS synced FROM helius_webhook_sync`)[0];
  const verify = (chatId: number, wallet: string) =>
    conn`INSERT INTO alert_chats (chat_id, wallet, verified_wallet, wallet_verified_at) VALUES (${chatId}, ${wallet}, ${wallet}, now())
      ON CONFLICT (chat_id) DO UPDATE SET wallet = EXCLUDED.wallet, verified_wallet = EXCLUDED.verified_wallet, wallet_verified_at = EXCLUDED.wallet_verified_at`;

  beforeEach(async () => {
    await conn`TRUNCATE alert_setups, alert_follows, alert_chats`;
    await conn`UPDATE helius_webhook_sync SET dirty_version = 1, synced_version = 0, last_attempt_at = NULL`;
  });
  afterAll(() => conn.end({ timeout: 5 }));

  it("marks the set dirty only when a verified wallet changes, and drops verification when the wallet changes", async () => {
    await conn`UPDATE helius_webhook_sync SET synced_version = dirty_version`;
    const before = await state();
    await conn`INSERT INTO alert_chats (chat_id, wallet) VALUES (1, ${A})`;
    await conn`UPDATE alert_chats SET threshold_bps = 50 WHERE chat_id = 1`;
    expect((await state()).dirty).toBe(before.dirty);
    await verify(1, A);
    expect((await state()).dirty).toBe(before.dirty + 1);
    await conn`UPDATE alert_chats SET wallet = ${B} WHERE chat_id = 1`;
    expect(await conn`SELECT wallet, verified_wallet, wallet_verified_at FROM alert_chats`).toEqual([{ wallet: B, verified_wallet: null, wallet_verified_at: null }]);
    expect((await state()).dirty).toBe(before.dirty + 2);
    await verify(2, A);
    await conn`DELETE FROM alert_chats WHERE chat_id = 2`;
    expect((await state()).dirty).toBe(before.dirty + 4);
    await expect(conn`UPDATE alert_chats SET verified_wallet = ${A}, wallet_verified_at = now() WHERE chat_id = 1`).resolves.toBeDefined();
    expect(await conn`SELECT verified_wallet FROM alert_chats`).toEqual([{ verified_wallet: null }]);
  });

  it("syncs only verified wallets, skips when clean, and throttles a second run within the interval", async () => {
    await verify(1, B);
    await verify(2, A);
    await conn`INSERT INTO alert_chats (chat_id, wallet) VALUES (3, ${"So11111111111111111111111111111111111111112"})`;
    const admin = fakeAdmin();
    let clock = NOW;
    expect(await syncWalletWebhook(conn, config(admin), () => clock)).toEqual({ status: "synced", outcome: { action: "updated", webhookId: "id", addresses: 2 }, dirty: false });
    expect(admin.targets).toEqual([{ webhookUrl: "https://parallax.example/api/helius/webhook", authHeader: SECRET, addresses: [A, B].sort() }]);
    expect(await syncWalletWebhook(conn, config(admin), () => clock)).toEqual({ status: "clean" });

    await conn`DELETE FROM alert_chats WHERE chat_id = 1`;
    clock += 1000;
    expect(await syncWalletWebhook(conn, config(admin), () => clock)).toEqual({ status: "throttled" });
    clock += SYNC_MIN_INTERVAL_MS;
    expect(await syncWalletWebhook(conn, config(admin), () => clock)).toMatchObject({ status: "synced", dirty: false });
    expect(admin.targets.at(-1)?.addresses).toEqual([A]);
    expect(await syncWalletWebhook(conn, config(admin), () => clock, { manual: true })).toEqual({ status: "throttled" });
    clock += SYNC_MIN_INTERVAL_MS;
    expect(await syncWalletWebhook(conn, config(admin), () => clock, { manual: true })).toMatchObject({ status: "synced" });
    expect(admin.sync).toHaveBeenCalledTimes(3);
  });

  it("calls Helius outside the lock and runs one more pass when wallets change meanwhile", async () => {
    await verify(1, A);
    const admin = fakeAdmin(async (target) => {
      if (target.addresses.length === 1) await verify(2, B);
      const [{ held }] = await conn<{ held: number }[]>`SELECT count(*)::int AS held FROM pg_locks WHERE locktype = 'advisory' AND objid = 0 AND classid = 7008`;
      expect(held).toBe(0);
      return { action: "updated", webhookId: "id", addresses: target.addresses.length };
    });
    expect(await syncWalletWebhook(conn, config(admin), () => NOW)).toMatchObject({ status: "synced", dirty: false, outcome: { addresses: 2 } });
    expect(admin.sync).toHaveBeenCalledTimes(2);
    const { dirty, synced } = await state();
    expect(synced).toBe(dirty);
  });

  it("returns busy while another sync holds the lock", async () => {
    await verify(1, A);
    const admin = fakeAdmin();
    let release!: () => void;
    const held = new Promise<void>((resolve) => (release = resolve));
    const locking = conn.begin(async (tx) => {
      await tx`SELECT pg_advisory_xact_lock(7008, 0)`;
      await held;
    });
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(await syncWalletWebhook(conn, config(admin), () => NOW)).toEqual({ status: "busy" });
    release();
    await locking;
    expect(admin.sync).not.toHaveBeenCalled();
  });

  it("keeps the dirty flag when Helius fails, and the trigger never throws", async () => {
    await verify(1, A);
    const admin = fakeAdmin(async () => Promise.reject(new Error("helius down")));
    const errors = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const trigger = createWalletSyncTrigger(conn, config(admin), () => NOW);
    await Promise.all([trigger(), trigger()]);
    expect(admin.sync).toHaveBeenCalledTimes(1);
    expect(errors).toHaveBeenCalledWith("helius webhook sync failed:", { name: "Error" });
    errors.mockRestore();
    const { dirty, synced } = await state();
    expect(synced).toBeLessThan(dirty);
    await expect(createWalletSyncTrigger(conn, null)()).resolves.toBeUndefined();
  });

  it("asks for a sync when the bot links, removes or deletes a wallet, and not otherwise", async () => {
    const registry: Asset[] = [];
    const walletsChanged = vi.fn();
    const telegram: TelegramBotClient = { sendMessage: vi.fn(async () => undefined), answerCallbackQuery: vi.fn(async () => undefined) };
    const deps: BotDeps = {
      db: conn,
      telegram,
      subjects: subjectIndex(registry),
      assets: registry,
      wallets: null,
      webhookSecret: SECRET,
      siteUrl: "https://parallax.example",
      chatLimiter: createIpRateLimiter({ capacity: 100, refillPerMinute: 100 }),
      walletsChanged,
      now: () => NOW,
    };
    await respond(deps, 7, "/wallet not-a-wallet");
    await respond(deps, 7, "/help");
    expect(walletsChanged).not.toHaveBeenCalled();
    await respond(deps, 7, `/wallet ${A}`);
    expect(await conn`SELECT verified_wallet FROM alert_chats WHERE chat_id = 7`).toEqual([{ verified_wallet: null }]);
    await respond(deps, 7, "/wallet off");
    await respond(deps, 7, "/stop");
    expect(walletsChanged).toHaveBeenCalledTimes(3);
    await respond(deps, 7, "/stop");
    expect(walletsChanged).toHaveBeenCalledTimes(3);
  });
});
