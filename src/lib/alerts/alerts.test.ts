import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { insertSnapshots, syncRegistry, type SnapshotRow } from "@/lib/db/repo";
import { connectTestDb, resetTables } from "@/lib/db/test-db";
import type { Asset } from "@/lib/domain/types";
import { createIpRateLimiter } from "@/lib/trade/rate-limit";
import { TelegramError, type InlineKeyboard, type TelegramBotClient, type TelegramClient } from "@/lib/sources/telegram";

interface Sent {
  chatId: number;
  text: string;
  keyboard?: InlineKeyboard;
}
import { handleTelegramWebhook, respond, type BotDeps } from "./bot";
import { ALERT_COOLDOWN_MS, MAX_ACTIVE_ALERTS_PER_CHAT } from "./model";
import { createPendingAlert, PENDING_TTL_MS } from "./repo";
import { runAlerts, subjectIndex } from "./run";
import { handleCreateAlert, MAX_PENDING_PER_CREATOR, type CreateAlertDeps } from "./server";

const db = await connectTestDb("test_alerts");

const NOW = Date.parse("2026-12-09T16:00:00Z");
const NVDAX = "Xsc9qvGR1efVDFGLrVsmkzv3qi45LTBjeUKSPmx9qEh";
const CHAT = 5_123_456_789;
const OTHER_CHAT = 42;
const SECRET = "s".repeat(40);
const SITE = "https://parallax.test";

const registry: Asset[] = [
  {
    rwaId: "nvidia",
    name: "Nvidia",
    ticker: "NVDA",
    assetClass: "stock",
    referenceSymbol: "NVDA",
    tokens: [{ coinId: "nvidia-xstock", symbol: "NVDAx", issuerId: "x", issuerName: "xStocks", mint: NVDAX }],
  },
];
const subjects = subjectIndex(registry);

function token(n: number): string {
  return `${"T".repeat(40)}${String(n).padStart(3, "a")}`;
}

function snap(at: number, gapPct: number, verdict: "premium" | "drift" = "premium"): SnapshotRow {
  return {
    observedAt: at,
    mint: NVDAX,
    rwaId: "nvidia",
    tokenPriceUsd: 133.4,
    multiplier: null,
    liquidityUsd: 1_000_000,
    stockRefPrice: null,
    referenceSymbol: "NVDA",
    referencePrice: 135.07,
    referenceObservedAt: at,
    referenceSource: "finnhub",
    session: verdict === "premium" ? "open" : "closed",
    closedReason: verdict === "premium" ? null : "overnight",
    gapPct,
    verdict,
    driftReason: verdict === "premium" ? null : "market_closed",
  };
}

function fakeTelegram(): TelegramBotClient & { sent: Sent[]; answers: { id: string; text?: string }[] } {
  const sent: Sent[] = [];
  const answers: { id: string; text?: string }[] = [];
  return {
    sent,
    answers,
    sendMessage: vi.fn(async (chatId: number, text: string, keyboard?: InlineKeyboard) => void sent.push({ chatId, text, ...(keyboard ? { keyboard } : {}) })),
    answerCallbackQuery: vi.fn(async (id: string, text?: string) => void answers.push({ id, text })),
  };
}

describe.runIf(db)("alerts end to end (requires local Postgres: pnpm db:up)", () => {
  const conn = db!;
  let telegram: ReturnType<typeof fakeTelegram>;
  const bot = (chatLimiter = createIpRateLimiter({ capacity: 1000, refillPerMinute: 1000 })): BotDeps => ({
    db: conn,
    telegram,
    subjects,
    assets: registry,
    wallets: null,
    webhookSecret: SECRET,
    siteUrl: SITE,
    chatLimiter,
    now: () => NOW,
  });

  beforeEach(async () => {
    await resetTables(conn);
    await syncRegistry(conn, registry);
    telegram = fakeTelegram();
  });
  afterAll(() => conn.end({ timeout: 5 }));

  async function activeAlert(n = 1, overrides: { thresholdPct?: number; minSizeUsd?: number; chatId?: number } = {}): Promise<number> {
    await createPendingAlert(conn, { mint: NVDAX, direction: "discount", thresholdPct: overrides.thresholdPct ?? 1, minSizeUsd: overrides.minSizeUsd ?? 0, tradeSizeUsd: null }, token(n), NOW);
    const text = await respond(bot(), overrides.chatId ?? CHAT, `/start ${token(n)}`);
    const id = Number(/#(\d+)/.exec(text)?.[1]);
    expect(id).toBeGreaterThan(0);
    return id;
  }

  it("activates from the Telegram link once, describes the rule, and expires stale links", async () => {
    await createPendingAlert(conn, { mint: NVDAX, direction: "discount", thresholdPct: 1, minSizeUsd: 5000, tradeSizeUsd: null }, token(1), NOW);
    const first = await respond(bot(), CHAT, `/start ${token(1)}`);
    expect(first).toContain("NVDAx (xStocks) at least 1% below real NVDA, while the market is open, if at least $5,000 can be filled net of costs");
    expect(await respond(bot(), OTHER_CHAT, `/start ${token(1)}`)).toMatch(/expired or was already used/);

    await createPendingAlert(conn, { mint: NVDAX, direction: "discount", thresholdPct: 1, minSizeUsd: 0, tradeSizeUsd: null }, token(2), NOW - PENDING_TTL_MS - 1);
    expect(await respond(bot(), CHAT, `/start ${token(2)}`)).toMatch(/expired/);
    expect(await respond(bot(), CHAT, "/start not-a-token")).toMatch(/not valid/);
  });

  it("lists and stops only the chat's own alerts", async () => {
    const mine = await activeAlert(1);
    const theirs = await activeAlert(2, { chatId: OTHER_CHAT });
    expect(await respond(bot(), CHAT, "/alerts")).toContain(`#${mine} NVDAx`);
    expect(await respond(bot(), CHAT, "/alerts")).not.toContain(`#${theirs}`);
    expect(await respond(bot(), CHAT, `/stop ${theirs}`)).toBe(`You have no active alert #${theirs}.`);
    expect(await respond(bot(), CHAT, `/stop ${mine}`)).toBe(`Alert #${mine} is off.`);
    expect(await respond(bot(), CHAT, "/alerts")).toMatch(/no active alerts/);
    expect(await respond(bot(), OTHER_CHAT, "/stopall")).toBe("Turned off 1 alert.");
  });

  it("caps active alerts per chat", async () => {
    for (let i = 0; i < MAX_ACTIVE_ALERTS_PER_CHAT; i++) await activeAlert(i + 1);
    await createPendingAlert(conn, { mint: NVDAX, direction: "discount", thresholdPct: 1, minSizeUsd: 0, tradeSizeUsd: null }, token(99), NOW);
    expect(await respond(bot(), CHAT, `/start ${token(99)}`)).toMatch(/already have 10 active alerts/);
  });

  it("fires once on a tradable gap, logs it, waits for the gap to close, then re-arms", async () => {
    const id = await activeAlert(1);
    await insertSnapshots(conn, [snap(NOW - 60_000, -1.24)]);
    const deps = { db: conn, telegram, subjects, siteUrl: SITE };

    expect(await runAlerts(deps, NOW)).toMatchObject({ active: 1, fired: 1, delivered: 1 });
    expect(telegram.sent).toHaveLength(1);
    expect(telegram.sent[0].chatId).toBe(CHAT);
    expect(telegram.sent[0].keyboard?.[0][0]).toEqual({ text: "Trade on Parallax", url: `${SITE}/trade/${NVDAX}?side=buy` });
    expect(telegram.sent[0].keyboard?.[1][0]).toEqual({ text: "Turn this alert off", callback_data: `off:${id}` });
    expect(telegram.sent[0].text).toContain("NYSE open · tradable gap\nNVDAx by xStocks · liq $1M");

    expect(await runAlerts(deps, NOW + 60_000)).toMatchObject({ fired: 0 });
    await insertSnapshots(conn, [snap(NOW + 2 * 60_000, -0.3)]);
    expect(await runAlerts(deps, NOW + 3 * 60_000)).toMatchObject({ rearmed: 1, fired: 0 });
    await insertSnapshots(conn, [snap(NOW + 4 * 60_000, -1.5)]);
    expect(await runAlerts(deps, NOW + 5 * 60_000)).toMatchObject({ fired: 0 });
    await insertSnapshots(conn, [snap(NOW + ALERT_COOLDOWN_MS, -1.5)]);
    expect(await runAlerts(deps, NOW + ALERT_COOLDOWN_MS + 60_000)).toMatchObject({ fired: 1 });

    const events = await conn`SELECT alert_id, delivered, gap_pct FROM alert_events ORDER BY id`;
    expect(events.map((e) => [Number(e.alert_id), e.delivered, e.gap_pct])).toEqual([
      [id, true, -1.24],
      [id, true, -1.5],
    ]);
  });

  it("ignores drift and stops a chat that blocked the bot", async () => {
    await activeAlert(1);
    await insertSnapshots(conn, [snap(NOW - 60_000, -3, "drift")]);
    expect(await runAlerts({ db: conn, telegram, subjects, siteUrl: SITE }, NOW)).toMatchObject({ fired: 0 });

    await insertSnapshots(conn, [snap(NOW, -3)]);
    const blocked: TelegramClient = { sendMessage: vi.fn(async () => Promise.reject(new TelegramError(403, true))) };
    expect(await runAlerts({ db: conn, telegram: blocked, subjects, siteUrl: SITE }, NOW + 60_000)).toMatchObject({ fired: 1, delivered: 0 });
    const [event] = await conn`SELECT delivered, error FROM alert_events`;
    expect(event).toMatchObject({ delivered: false, error: "telegram 403" });
    expect(await conn`SELECT status FROM alerts`).toEqual([{ status: "stopped" }]);
  });

  it("gives the alert back when Telegram fails for a transient reason, and stops sending that run", async () => {
    const first = await activeAlert(1);
    await activeAlert(2, { chatId: OTHER_CHAT });
    await insertSnapshots(conn, [snap(NOW - 60_000, -2)]);
    const down: TelegramClient = { sendMessage: vi.fn(async () => Promise.reject(new TelegramError(502, false))) };
    expect(await runAlerts({ db: conn, telegram: down, subjects, siteUrl: SITE }, NOW)).toMatchObject({ fired: 1, delivered: 0 });
    expect(down.sendMessage).toHaveBeenCalledTimes(1);
    expect(await conn`SELECT armed, last_fired_at FROM alerts WHERE id = ${first}`).toEqual([{ armed: true, last_fired_at: null }]);
    expect(await conn`SELECT delivered, error FROM alert_events`).toEqual([{ delivered: false, error: "telegram 502" }]);

    expect(await runAlerts({ db: conn, telegram, subjects, siteUrl: SITE }, NOW + 60_000)).toMatchObject({ fired: 2, delivered: 2 });
  });

  it("does not double-send when two runs overlap", async () => {
    await activeAlert(1);
    await insertSnapshots(conn, [snap(NOW - 60_000, -2)]);
    const deps = { db: conn, telegram, subjects, siteUrl: SITE };
    const [a, b] = await Promise.all([runAlerts(deps, NOW), runAlerts(deps, NOW)]);
    expect(a.fired + b.fired).toBe(1);
    expect(telegram.sent).toHaveLength(1);
  });

  it("deletes expired pending alerts", async () => {
    await createPendingAlert(conn, { mint: NVDAX, direction: "premium", thresholdPct: 1, minSizeUsd: 0, tradeSizeUsd: null }, token(5), NOW - PENDING_TTL_MS - 1);
    expect(await runAlerts({ db: conn, telegram, subjects, siteUrl: SITE }, NOW)).toMatchObject({ expiredPending: 1, active: 0 });
  });

  describe("webhook", () => {
    function update(text: string, type = "private", chatId = CHAT, secret: string | null = SECRET): Request {
      return new Request("http://localhost/api/telegram/webhook", {
        method: "POST",
        headers: { "content-type": "application/json", ...(secret ? { "x-telegram-bot-api-secret-token": secret } : {}) },
        body: JSON.stringify({ update_id: 1, message: { message_id: 1, chat: { id: chatId, type }, text } }),
      });
    }

    it("rejects calls without the secret and ignores group chats", async () => {
      expect((await handleTelegramWebhook(update("/alerts", "private", CHAT, null), bot())).status).toBe(401);
      expect((await handleTelegramWebhook(update("/alerts", "private", CHAT, "wrong".repeat(10)), bot())).status).toBe(401);
      expect((await handleTelegramWebhook(update("/alerts", "group"), bot())).status).toBe(200);
      expect(telegram.sent).toEqual([]);
    });

    it("drops messages from a chat over its rate limit", async () => {
      const limiter = createIpRateLimiter({ capacity: 1, refillPerMinute: 1 });
      await handleTelegramWebhook(update("/alerts"), bot(limiter));
      await handleTelegramWebhook(update("/alerts"), bot(limiter));
      expect(telegram.sent).toHaveLength(1);
    });

    it("replies to commands in private chats", async () => {
      const response = await handleTelegramWebhook(update("/alerts"), bot());
      expect(response.status).toBe(200);
      expect(telegram.sent).toEqual([{ chatId: CHAT, text: `You have no active alerts. Create one at ${SITE}/alerts or send /follow NVDA.` }]);
    });
  });

  describe("create alert API", () => {
    const config = { botToken: "123456:ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghi", botUsername: "ParallaxAlertsBot", webhookSecret: SECRET, siteUrl: SITE };
    const create = (overrides: Partial<CreateAlertDeps> = {}): CreateAlertDeps => ({
      db: conn,
      config,
      subjects,
      limiter: createIpRateLimiter({ capacity: 100, refillPerMinute: 100 }),
      now: () => NOW,
      token: (() => {
        let n = 7;
        return () => token(n++);
      })(),
      ...overrides,
    });
    const post = (body: unknown) =>
      new Request("http://localhost/api/alerts", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

    it("creates a pending alert and returns a one-time Telegram link", async () => {
      const response = await handleCreateAlert(post({ mint: NVDAX, direction: "discount", thresholdPct: 1.234, minSizeUsd: 4999.6 }), create());
      expect(response.status).toBe(200);
      const body = await response.json();
      expect(body).toEqual({
        link: `https://t.me/ParallaxAlertsBot?start=${token(7)}`,
        expiresAt: NOW + PENDING_TTL_MS,
        description: "NVDAx (xStocks) at least 1.23% below real NVDA, while the market is open, if at least $5,000 can be filled net of costs",
      });
      const [row] = await conn`SELECT status, link_token_hash, threshold_pct, min_size_usd FROM alerts`;
      expect(row).toMatchObject({ status: "pending", threshold_pct: 1.23, min_size_usd: 5000 });
      expect(row.link_token_hash).not.toContain(token(7));
    });

    it("caps unexpired pending links per visitor and keeps no raw IP", async () => {
      const deps = create();
      const body = { mint: NVDAX, direction: "discount", thresholdPct: 1, minSizeUsd: 0 };
      for (let i = 0; i < MAX_PENDING_PER_CREATOR; i++) expect((await handleCreateAlert(post(body), deps)).status).toBe(200);
      const blocked = await handleCreateAlert(post(body), deps);
      expect(blocked.status).toBe(429);
      expect(await blocked.json()).toEqual({ error: expect.stringMatching(/waiting to be turned on/) });
      const rows = await conn`SELECT DISTINCT creator_hash FROM alerts`;
      expect(rows).toHaveLength(1);
      expect(rows[0].creator_hash).toMatch(/^[0-9a-f]{64}$/);

      await conn`UPDATE alerts SET expires_at = ${new Date(NOW - 1)}`;
      expect((await handleCreateAlert(post(body), deps)).status).toBe(200);
      expect(await conn`SELECT count(*)::int AS n FROM alerts`).toEqual([{ n: 1 }]);
    });

    it("validates input and refuses when alerts are not configured", async () => {
      expect((await handleCreateAlert(post({ mint: NVDAX, direction: "discount", thresholdPct: 0.05, minSizeUsd: 0 }), create())).status).toBe(400);
      expect((await handleCreateAlert(post({ mint: NVDAX, direction: "sideways", thresholdPct: 1, minSizeUsd: 0 }), create())).status).toBe(400);
      expect((await handleCreateAlert(post({ mint: NVDAX, direction: "discount", thresholdPct: 1, minSizeUsd: 0, chatId: 1 }), create())).status).toBe(400);
      expect(
        (await handleCreateAlert(post({ mint: "CcbcfCwriT3xXuVi6y71t8e6fKt7trshEYqwH6Cmpump", direction: "discount", thresholdPct: 1, minSizeUsd: 0 }), create())).status,
      ).toBe(404);
      expect((await handleCreateAlert(post({ mint: NVDAX, direction: "discount", thresholdPct: 1, minSizeUsd: 0 }), create({ config: null }))).status).toBe(503);
      expect(await conn`SELECT id FROM alerts`).toEqual([]);
    });
  });
});
