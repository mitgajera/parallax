import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { insertSnapshots, syncRegistry, type SnapshotRow } from "@/lib/db/repo";
import { connectTestDb, resetTables } from "@/lib/db/test-db";
import type { Asset } from "@/lib/domain/types";
import { TelegramError, type InlineKeyboard, type TelegramBotClient, type TelegramClient } from "@/lib/sources/telegram";

interface Sent {
  chatId: number;
  text: string;
  keyboard?: InlineKeyboard;
}
import { createIpRateLimiter } from "@/lib/trade/rate-limit";
import { respond, type BotDeps } from "./bot";
import { MAX_FOLLOWS } from "./model";
import { companyIndex, handleCreateSetup, handleForget, handleSetupStatus, MANAGE_HEADER, type PersonalDeps } from "./personal-server";
import { createPendingAlert, PENDING_TTL_MS } from "./repo";
import { runAlerts, subjectIndex } from "./run";
import type { WalletReader } from "./wallet";

const db = await connectTestDb("test_alert_prefs");

const NOW = Date.parse("2026-12-09T16:00:00Z");
const NVDAX = "Xsc9qvGR1efVDFGLrVsmkzv3qi45LTBjeUKSPmx9qEh";
const TSLAX = "XsDoVfqeBukxuZHWhdvWHBhgEHjGNst4MLodqsJHzoB";
const WALLET = "9WzDXwBbmkg8ZTbNMqUxvQRAyrZzDsGYdLVL9zYtAWWM";
const CHAT = 5_123_456_789;
const HOLDER = 77;
const SECRET = "s".repeat(40);
const SITE = "https://parallax.test";

function company(rwaId: string, ticker: string, mint: string, symbol: string): Asset {
  return { rwaId, name: ticker, ticker, assetClass: "stock", referenceSymbol: ticker, tokens: [{ coinId: `${rwaId}-x`, symbol, issuerId: "x", issuerName: "xStocks", mint }] };
}

const filler = Array.from({ length: MAX_FOLLOWS }, (_, i) => company(`co-${i}`, `CO${i}`, `Fi11er${String(i).padStart(2, "0")}${"z".repeat(30)}`, `CO${i}x`));
const registry: Asset[] = [company("nvidia", "NVDA", NVDAX, "NVDAx"), company("tesla", "TSLA", TSLAX, "TSLAx"), ...filler];
const subjects = subjectIndex(registry);

function token(n: number): string {
  return `${"P".repeat(40)}${String(n).padStart(3, "a")}`;
}

function snap(mint: string, rwaId: string, at: number, gapPct: number, open = true): SnapshotRow {
  return {
    observedAt: at,
    mint,
    rwaId,
    tokenPriceUsd: 133.4,
    multiplier: null,
    liquidityUsd: 1_000_000,
    stockRefPrice: null,
    referenceSymbol: rwaId === "nvidia" ? "NVDA" : "TSLA",
    referencePrice: 135.07,
    referenceObservedAt: at,
    referenceSource: "finnhub",
    session: open ? "open" : "pre",
    closedReason: null,
    gapPct,
    verdict: open ? "premium" : "drift",
    driftReason: open ? null : "pre_market",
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

describe.runIf(db)("personal alerts end to end (requires local Postgres: pnpm db:up)", () => {
  const conn = db!;
  let telegram: ReturnType<typeof fakeTelegram>;
  let wallets: WalletReader & { calls: string[] };
  let clock = NOW;
  const bot = (): BotDeps => ({
    db: conn,
    telegram,
    subjects,
    assets: registry,
    wallets,
    webhookSecret: SECRET,
    siteUrl: SITE,
    chatLimiter: createIpRateLimiter({ capacity: 1000, refillPerMinute: 1000 }),
    now: () => clock,
  });
  const run = (now: number, reader: WalletReader | null = null) => runAlerts({ db: conn, telegram, subjects, siteUrl: SITE, wallets: reader }, now);

  beforeEach(async () => {
    await resetTables(conn);
    await conn`TRUNCATE alert_setups, alert_follows, alert_chats`;
    await syncRegistry(conn, registry);
    telegram = fakeTelegram();
    const calls: string[] = [];
    wallets = { calls, heldRwaIds: vi.fn(async (owner: string) => (calls.push(owner), ["tesla"])) };
    clock = NOW;
  });
  afterAll(() => conn.end({ timeout: 5 }));

  describe("bot commands", () => {
    it("follows through the registry, sets the trigger and lists everything", async () => {
      expect(await respond(bot(), CHAT, "/follow nvda")).toBe("Following NVDA (NVDA).");
      expect(await respond(bot(), CHAT, "/follow NVDAx")).toBe("You already follow NVDA.");
      expect(await respond(bot(), CHAT, "/follow AAPL")).toBe("AAPL is not a verified company on Parallax.");
      expect(await respond(bot(), CHAT, "/follow")).toMatch(/Send a ticker/);
      expect(await respond(bot(), CHAT, "/threshold 50 below")).toBe("Trigger set to 50 bps (0.50%) below real.");
      expect(await respond(bot(), CHAT, "/threshold 5")).toMatch(/from 10 to 2000/);
      expect(await respond(bot(), CHAT, "/digest on")).toBe("Open digest on.");
      expect(await respond(bot(), CHAT, "/weekend maybe")).toBe("Send /weekend on or /weekend off.");
      expect(await respond(bot(), CHAT, "/quiet 22-7")).toBe("Quiet from 22:00 to 7:00 America/New_York. Gap alerts wait until it ends.");
      expect(await respond(bot(), CHAT, "/quiet 22-7 Nowhere/Land")).toMatch(/Unknown time zone/);

      const list = await respond(bot(), CHAT, "/list");
      expect(list).toContain("Following (1): NVDA");
      expect(list).toContain("Trigger: 50 bps (0.50%) below real, tradable gaps only");
      expect(list).toContain("Open digest: on. Weekend Signal: off.");
      expect(list).toContain("Quiet hours: 22-7 America/New_York");
      expect(list).toContain("Wallet: none");

      expect(await respond(bot(), CHAT, "/unfollow nvda")).toBe("Stopped following NVDA.");
      expect(await respond(bot(), CHAT, "/unfollow nvda")).toBe("You do not follow NVDA.");
    });

    it("caps follows per chat", async () => {
      for (const asset of filler) expect(await respond(bot(), CHAT, `/follow ${asset.ticker}`)).toMatch(/^Following/);
      expect(await respond(bot(), CHAT, "/follow NVDA")).toBe(`You already follow ${MAX_FOLLOWS} companies. /unfollow one first.`);
    });

    it("reads a wallet read only, keeps follows separate, and forgets it on /wallet off and /stop", async () => {
      expect(await respond(bot(), CHAT, "/wallet nope")).toMatch(/not a valid Solana wallet/);
      await respond(bot(), CHAT, "/follow TSLA");
      expect(await respond(bot(), CHAT, `/wallet ${WALLET}`)).toBe("Wallet 9WzD…AWWM linked, read only. Alerts now cover what it holds: TSLA.");
      expect(wallets.calls).toEqual([WALLET]);
      expect(await respond(bot(), CHAT, "/list")).toContain("Wallet 9WzD…AWWM: holds TSLA");

      expect(await respond(bot(), CHAT, "/wallet off")).toBe("Wallet removed from Parallax.");
      expect(await conn`SELECT wallet FROM alert_chats`).toEqual([{ wallet: null }]);
      expect(await conn`SELECT rwa_id, followed, held FROM alert_follows`).toEqual([{ rwa_id: "tesla", followed: true, held: false }]);

      await respond(bot(), CHAT, `/wallet ${WALLET}`);
      await createPendingAlert(conn, { mint: NVDAX, direction: "discount", thresholdPct: 1, minSizeUsd: 0, tradeSizeUsd: null }, token(1), NOW);
      await respond(bot(), CHAT, `/start ${token(1)}`);
      expect(await respond(bot(), CHAT, "/stop")).toBe("Deleted everything Parallax kept for this chat, including any wallet.");
      expect(await conn`SELECT count(*)::int AS n FROM alert_chats`).toEqual([{ n: 0 }]);
      expect(await conn`SELECT count(*)::int AS n FROM alert_follows`).toEqual([{ n: 0 }]);
      expect(await conn`SELECT count(*)::int AS n FROM alerts`).toEqual([{ n: 0 }]);
      expect(await respond(bot(), CHAT, "/stop")).toBe("Parallax keeps nothing for this chat.");
    });

    it("still links when the holdings read fails", async () => {
      wallets.heldRwaIds = vi.fn(async () => Promise.reject(new Error("down")));
      expect(await respond(bot(), CHAT, `/wallet ${WALLET}`)).toMatch(/Could not read its holdings right now/);
      expect(await run(NOW, { heldRwaIds: async () => ["tesla"] })).toMatchObject({ walletsRefreshed: 1 });
      expect(await conn`SELECT rwa_id, held FROM alert_follows`).toEqual([{ rwa_id: "tesla", held: true }]);
    });
  });

  describe("setup from the Alerts page", () => {
    const config = { botToken: "123456:ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghi", botUsername: "ParallaxAlertsBot", webhookSecret: SECRET, siteUrl: SITE };
    const deps = (overrides: Partial<PersonalDeps> = {}): PersonalDeps => ({
      db: conn,
      config,
      companies: companyIndex(registry),
      limiter: createIpRateLimiter({ capacity: 100, refillPerMinute: 100 }),
      now: () => clock,
      token: (() => {
        let n = 10;
        return () => token(n++);
      })(),
      ...overrides,
    });
    const request = (method: string, body?: unknown, manage?: string) =>
      new Request("http://localhost/api/alerts/personal", {
        method,
        headers: { "content-type": "application/json", ...(manage ? { [MANAGE_HEADER]: manage } : {}) },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
    const setup = { rwaIds: ["nvidia", "tesla"], wallet: WALLET, thresholdBps: 75, direction: "both", digest: true, weekend: false };

    it("creates a one-time link, links the chat on /start and reports status to the browser", async () => {
      const d = deps();
      const created = await handleCreateSetup(request("POST", setup), d);
      expect(created.status).toBe(200);
      const body = await created.json();
      expect(body).toEqual({ link: `https://t.me/ParallaxAlertsBot?start=${token(10)}`, expiresAt: NOW + PENDING_TTL_MS, manageToken: token(11) });
      expect(await (await handleSetupStatus(request("GET", undefined, body.manageToken), d)).json()).toEqual({ status: "pending" });

      const reply = await respond(bot(), CHAT, `/start ${token(10)}`);
      expect(reply).toContain("Personal alerts are on.\nFollowing: NVDA, TSLA\nTrigger: 75 bps above or below real");
      expect(reply).toContain("Alerts now cover what it holds: TSLA.");
      expect(await respond(bot(), HOLDER, `/start ${token(10)}`)).toMatch(/expired or was already used/);

      expect(await (await handleSetupStatus(request("GET", undefined, body.manageToken), d)).json()).toEqual({
        status: "linked",
        followed: ["NVDA", "TSLA"],
        held: ["TSLA"],
        wallet: "9WzD…AWWM",
        thresholdBps: 75,
        direction: "both",
        digest: true,
        weekend: false,
        quiet: null,
        timeZone: "America/New_York",
      });
      const [stored] = await conn`SELECT manage_token_hash FROM alert_chats`;
      expect(stored.manage_token_hash).toMatch(/^[0-9a-f]{64}$/);
      expect(stored.manage_token_hash).not.toContain(body.manageToken);

      expect((await handleForget(request("DELETE", { scope: "wallet" }, body.manageToken), d)).status).toBe(200);
      expect(await conn`SELECT wallet FROM alert_chats`).toEqual([{ wallet: null }]);
      expect(await conn`SELECT rwa_id, held FROM alert_follows ORDER BY rwa_id`).toEqual([
        { rwa_id: "nvidia", held: false },
        { rwa_id: "tesla", held: false },
      ]);
      expect(await (await handleForget(request("DELETE", { scope: "all" }, body.manageToken), d)).json()).toEqual({ removed: true });
      expect(await conn`SELECT count(*)::int AS n FROM alert_chats`).toEqual([{ n: 0 }]);
      expect(await (await handleSetupStatus(request("GET", undefined, body.manageToken), d)).json()).toEqual({ status: "none" });
    });

    it("removes a wallet from a setup that is not linked yet, and expires setups", async () => {
      const d = deps();
      const { manageToken } = await (await handleCreateSetup(request("POST", { ...setup, rwaIds: [] }), d)).json();
      await handleForget(request("DELETE", { scope: "wallet" }, manageToken), d);
      expect(await conn`SELECT count(*)::int AS n FROM alert_setups`).toEqual([{ n: 0 }]);

      await handleCreateSetup(request("POST", setup), d);
      expect(await run(NOW + PENDING_TTL_MS + 1)).toMatchObject({ expiredPending: 1 });
      expect(await conn`SELECT count(*)::int AS n FROM alert_setups`).toEqual([{ n: 0 }]);
    });

    it("validates input and the manage token", async () => {
      const d = deps();
      expect((await handleCreateSetup(request("POST", { ...setup, rwaIds: ["apple"] }), d)).status).toBe(404);
      expect((await handleCreateSetup(request("POST", { ...setup, rwaIds: [], wallet: null }), d)).status).toBe(400);
      expect((await handleCreateSetup(request("POST", { ...setup, rwaIds: filler.map((a) => a.rwaId).concat("nvidia") }), d)).status).toBe(400);
      expect((await handleCreateSetup(request("POST", { ...setup, wallet: "not-a-wallet" }), d)).status).toBe(400);
      expect((await handleCreateSetup(request("POST", { ...setup, thresholdBps: 5 }), d)).status).toBe(400);
      expect((await handleCreateSetup(request("POST", { ...setup, chatId: 1 }), d)).status).toBe(400);
      expect((await handleCreateSetup(request("POST", setup), deps({ config: null }))).status).toBe(503);
      expect((await handleSetupStatus(request("GET"), d)).status).toBe(400);
      expect((await handleSetupStatus(request("GET", undefined, "short"), d)).status).toBe(400);
      expect((await handleForget(request("DELETE", { scope: "everything" }, token(1)), d)).status).toBe(400);
      expect(await conn`SELECT count(*)::int AS n FROM alert_setups`).toEqual([{ n: 0 }]);
    });
  });

  describe("cron run", () => {
    it("fires once per followed or held company on a tradable gap, then re-arms", async () => {
      await respond(bot(), CHAT, "/follow NVDA");
      await respond(bot(), HOLDER, `/wallet ${WALLET}`);
      await insertSnapshots(conn, [snap(NVDAX, "nvidia", NOW - 60_000, -1.24), snap(TSLAX, "tesla", NOW - 60_000, 2.5)]);

      expect(await run(NOW)).toMatchObject({ followFired: 2 });
      const mine = telegram.sent.find((m) => m.chatId === CHAT)!;
      expect(mine.text).toContain("<b>NVDA</b> ▼ -1.24% · NVDA\n<b>NVDAx</b> (xStocks) trades 1.24% below real NVDA");
      expect(mine.text).toContain("NYSE open, tradable gap");
      expect(mine.keyboard).toEqual([
        [
          { text: "Trade on Parallax", url: `${SITE}/trade/${NVDAX}?side=buy` },
          { text: "View chart", url: `${SITE}/asset/nvidia` },
        ],
        [
          { text: "Unfollow NVDA", callback_data: "uf:NVDA" },
          { text: "Mute 1 hour", callback_data: "mute" },
        ],
      ]);
      expect(telegram.sent.find((m) => m.chatId === HOLDER)!.keyboard?.[0][0]).toEqual({ text: "Trade on Parallax", url: `${SITE}/trade/${TSLAX}?side=sell` });

      expect(await run(NOW + 60_000)).toMatchObject({ followFired: 0 });
      await insertSnapshots(conn, [snap(NVDAX, "nvidia", NOW + 2 * 60_000, -0.2)]);
      await run(NOW + 3 * 60_000);
      expect(await conn`SELECT armed FROM alert_follows WHERE chat_id = ${CHAT}`).toEqual([{ armed: true }]);
    });

    it("ignores drift and holds alerts in quiet hours", async () => {
      await respond(bot(), CHAT, "/follow NVDA");
      await insertSnapshots(conn, [snap(NVDAX, "nvidia", NOW - 60_000, -3, false)]);
      expect(await run(NOW)).toMatchObject({ followFired: 0 });

      await respond(bot(), CHAT, "/quiet 10-12");
      await insertSnapshots(conn, [snap(NVDAX, "nvidia", NOW, -3)]);
      expect(await run(NOW + 60_000)).toMatchObject({ followFired: 0 });
      await respond(bot(), CHAT, "/quiet off");
      expect(await run(NOW + 60_000)).toMatchObject({ followFired: 1 });
    });

    it("forgets a chat, wallet included, once it blocks the bot", async () => {
      await respond(bot(), CHAT, `/wallet ${WALLET}`);
      await insertSnapshots(conn, [snap(TSLAX, "tesla", NOW - 60_000, -2)]);
      const blocked: TelegramClient = { sendMessage: vi.fn(async () => Promise.reject(new TelegramError(403, true))) };
      await runAlerts({ db: conn, telegram: blocked, subjects, siteUrl: SITE }, NOW);
      expect(await conn`SELECT count(*)::int AS n FROM alert_chats`).toEqual([{ n: 0 }]);
    });

    it("sends the open digest once, 15 minutes before the bell, with drift-labelled gaps", async () => {
      const digestAt = Date.parse("2026-12-09T14:16:00Z");
      clock = digestAt;
      await respond(bot(), CHAT, "/follow NVDA");
      await respond(bot(), CHAT, "/follow TSLA");
      await respond(bot(), CHAT, "/digest on");
      await insertSnapshots(conn, [snap(NVDAX, "nvidia", digestAt - 60_000, -0.4, false)]);

      expect(await run(digestAt)).toMatchObject({ digests: 1 });
      expect(telegram.sent[0].text).toBe(
        [
          "<b>NYSE opens in 15 min</b> · 9:30 AM ET",
          "Token vs last real price. Drift only, not tradable until the open.",
          "<pre>NVDA  ▼ -0.40%  NVDAx",
          "TSLA  no fresh price</pre>",
          "<i>Token data by CoinGecko · /digest off stops this message.</i>",
        ].join("\n"),
      );
      expect(await run(digestAt + 60_000)).toMatchObject({ digests: 0 });
      expect(await run(Date.parse("2026-12-09T14:00:00Z"))).toMatchObject({ digests: 0 });
    });

    it("sends Weekend Signal locked once the commit is confirmed, with the chat's companies", async () => {
      const closeAt = Date.parse("2026-12-04T21:00:00Z");
      const openAt = Date.parse("2026-12-07T14:30:00Z");
      const lockAt = openAt - 15 * 60_000;
      const payload = JSON.stringify({ kind: "parallax.weekend-forecast", v: 1, forecasts: [{ ticker: "NVDA", symbol: "NVDAx", mint: NVDAX, impliedMovePct: 0.84 }, { ticker: "TSLA", symbol: "TSLAx", mint: TSLAX, impliedMovePct: -1.2 }] });
      await respond(bot(), CHAT, "/follow NVDA");
      await respond(bot(), CHAT, "/weekend on");
      const now = lockAt + 3 * 60_000;
      expect(await run(now)).toMatchObject({ weekendNotices: 0 });

      await conn`
        INSERT INTO weekend_commits (close_at, close_date, open_at, lock_at, payload, sha256, memo, status, signature, confirmed_at)
        VALUES (${new Date(closeAt)}, '2026-12-04', ${new Date(openAt)}, ${new Date(lockAt)}, ${payload}, ${"a".repeat(64)}, 'memo', 'confirmed', 'sig', ${new Date(now)})`;
      expect(await run(now)).toMatchObject({ weekendNotices: 1 });
      expect(telegram.sent[0].text).toContain("<b>Weekend Signal locked</b>\n2 forecasts for the Monday open, committed on Solana before the bell.");
      expect(telegram.sent[0].text).toContain("<pre>NVDA  NVDAx  ▲ +0.84%</pre>");
      expect(telegram.sent[0].keyboard).toEqual([[{ text: "Proof and method", url: `${SITE}/weekend` }]]);
      expect(telegram.sent[0].text).not.toContain("TSLA");
      expect(await run(now + 60_000)).toMatchObject({ weekendNotices: 0 });
    });

    it("deep-links a buy-below order with its size and never buys on its own", async () => {
      await createPendingAlert(conn, { mint: NVDAX, direction: "discount", thresholdPct: 1, minSizeUsd: 0, tradeSizeUsd: 500 }, token(3), NOW);
      expect(await respond(bot(), CHAT, `/start ${token(3)}`)).toContain("Buy $500 of NVDAx (xStocks) at least 1% below real NVDA");
      await insertSnapshots(conn, [snap(NVDAX, "nvidia", NOW - 60_000, -0.5, false)]);
      expect(await run(NOW)).toMatchObject({ fired: 0 });
      await insertSnapshots(conn, [snap(NVDAX, "nvidia", NOW, -1.3)]);
      expect(await run(NOW + 60_000)).toMatchObject({ fired: 1, delivered: 1 });
      expect(telegram.sent[0].text).toContain("Review and sign in your wallet. Nothing is bought automatically.");
      expect(telegram.sent[0].keyboard?.[0][0]).toEqual({ text: "Review buy order", url: `${SITE}/trade/${NVDAX}?side=buy&size=500` });
    });
  });
});
