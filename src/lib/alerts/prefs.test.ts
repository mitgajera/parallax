import { generateKeyPair, SignJWT } from "jose";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createPrivyVerifier } from "@/lib/auth/privy";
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
import { CHAT_TAKEN, respond, type BotDeps, UNLINKED } from "./bot";
import { MAX_FOLLOWS } from "./model";
import { companyIndex, handleConfirm, handleCreateSetup, handleForget, handleSetupStatus, type PersonalDeps } from "./personal-server";
import { LINK_CODE_TTL_MS, SETUP_TTL_MS } from "./prefs-repo";
import { createPendingAlert } from "./repo";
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
const APP_ID = "testprivyapp0000000000001";
const ALICE = "did:privy:alice0000000000000000001";
const BOB = "did:privy:bob00000000000000000002";
const keys = await generateKeyPair("ES256");
const verify = createPrivyVerifier(APP_ID, keys.publicKey);

function privyToken(sub: string, claims: { aud?: string; iss?: string; exp?: number } = {}): Promise<string> {
  return new SignJWT({})
    .setProtectedHeader({ alg: "ES256" })
    .setIssuer(claims.iss ?? "privy.io")
    .setAudience(claims.aud ?? APP_ID)
    .setSubject(sub)
    .setIssuedAt()
    .setExpirationTime(claims.exp ?? "1h")
    .sign(keys.privateKey);
}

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
      expect(list).toContain(
        [
          "<pre>Following    NVDA",
          "Threshold    50 bps (0.50%)",
          "Direction    below real",
          "Quiet hours  22-7 America/New_York",
          "Wallet       none",
          "Digest       on",
          "Weekend      off</pre>",
          "Gap alerts fire on tradable gaps only.",
        ].join("\n"),
      );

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
      expect(await respond(bot(), CHAT, "/list")).toContain(
        "Wallet       9WzD…AWWM, not verified\nDigest       off\nWeekend      off</pre>\nWallet holds: TSLA\nTrade alerts need the wallet verified on the alerts page.",
      );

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
      confirmLimiter: createIpRateLimiter({ capacity: 100, refillPerMinute: 100 }),
      verify,
      telegram,
      now: () => clock,
      token: (() => {
        let n = 10;
        return () => token(n++);
      })(),
      ...overrides,
    });
    const request = (method: string, body?: unknown, bearer?: string, path = "/api/alerts/personal") =>
      new Request(`http://localhost${path}`, {
        method,
        headers: { "content-type": "application/json", ...(bearer ? { authorization: `Bearer ${bearer}` } : {}) },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
    const setup = { rwaIds: ["nvidia", "tesla"], wallet: WALLET, thresholdBps: 75, direction: "both", digest: true, weekend: false };
    const create = async (d: PersonalDeps, user: string, body: unknown = setup) => {
      const response = await handleCreateSetup(request("POST", body, await privyToken(user)), d);
      expect(response.status).toBe(200);
      return (await response.json()) as { link: string; expiresAt: number };
    };
    const startArg = (link: string) => `/start ${new URL(link).searchParams.get("start")}`;
    const codeFrom = (reply: string) => {
      const match = /^Enter this code on Parallax to finish linking: (\d{3}) (\d{3})\. Only enter it on Parallax yourself and never share it\. If you did not start this, ignore it\.$/.exec(reply);
      expect(match).not.toBeNull();
      return `${match![1]}${match![2]}`;
    };
    const status = async (d: PersonalDeps, user: string) => (await handleSetupStatus(request("GET", undefined, await privyToken(user)), d)).json();
    const confirm = async (d: PersonalDeps, user: string, code: string) =>
      handleConfirm(request("POST", { code }, await privyToken(user), "/api/alerts/personal/confirm"), d);
    const wrongCode = (code: string) => String((Number(code) + 1) % 1_000_000).padStart(6, "0");
    const link = async (d: PersonalDeps, user: string, chat: number, name: string, body: unknown = setup) => {
      const code = codeFrom(await respond(bot(), chat, startArg((await create(d, user, body)).link), name));
      expect((await confirm(d, user, code)).status).toBe(200);
    };
    const owners = () => conn`SELECT chat_id::text AS chat, privy_user_id AS user, chat_name AS name, wallet FROM alert_chats ORDER BY chat_id`;

    it("links only after the account owner enters the code the bot sent, and reports status to that account only", async () => {
      const d = deps();
      const body = await create(d, ALICE);
      expect(body).toEqual({ link: `https://t.me/ParallaxAlertsBot?start=${token(10)}`, expiresAt: NOW + SETUP_TTL_MS });
      expect(SETUP_TTL_MS).toBe(10 * 60 * 1000);
      expect(await status(d, ALICE)).toEqual({ status: "pending", awaitingCode: false, telegram: null });

      const code = codeFrom(await respond(bot(), CHAT, `/start ${token(10)}`, "@alice_tg"));
      expect(await owners()).toEqual([]);
      expect(await status(d, ALICE)).toEqual({ status: "pending", awaitingCode: true, telegram: "@alice_tg" });
      expect(await status(d, BOB)).toEqual({ status: "none" });
      expect((await confirm(d, BOB, code)).status).toBe(404);
      expect(await owners()).toEqual([]);

      expect((await confirm(d, ALICE, code)).status).toBe(200);
      expect(await owners()).toEqual([{ chat: String(CHAT), user: ALICE, name: "@alice_tg", wallet: WALLET }]);
      expect(telegram.sent).toEqual([
        {
          chatId: CHAT,
          text: [
            "Linked to your Parallax account. Personal alerts are on.",
            "Following: NVDA, TSLA",
            "Trigger: 75 bps above or below real, while the market is open.",
            "Wallet 9WzD…AWWM linked, read only. Parallax reads its holdings shortly.",
            "/status shows your settings. /stop deletes everything.",
          ].join("\n"),
        },
      ]);
      expect(await respond(bot(), HOLDER, `/start ${token(10)}`)).toMatch(/expired or was already used/);
      expect((await confirm(d, ALICE, code)).status).toBe(404);

      await run(NOW, wallets);
      expect(await status(d, ALICE)).toEqual({
        status: "linked",
        telegram: "@alice_tg",
        followed: ["NVDA", "TSLA"],
        held: ["TSLA"],
        wallet: "9WzD…AWWM",
        walletVerified: false,
        thresholdBps: 75,
        direction: "both",
        digest: true,
        weekend: false,
        quiet: null,
        timeZone: "America/New_York",
      });
      expect(await status(d, BOB)).toEqual({ status: "none" });

      expect(await (await handleForget(request("DELETE", { scope: "all" }, await privyToken(BOB)), d)).json()).toEqual({ removed: false });
      expect((await handleForget(request("DELETE", { scope: "wallet" }, await privyToken(ALICE)), d)).status).toBe(200);
      expect(await conn`SELECT wallet FROM alert_chats`).toEqual([{ wallet: null }]);
      expect(await conn`SELECT rwa_id, held FROM alert_follows ORDER BY rwa_id`).toEqual([
        { rwa_id: "nvidia", held: false },
        { rwa_id: "tesla", held: false },
      ]);
      expect(await (await handleForget(request("DELETE", { scope: "all" }, await privyToken(ALICE)), d)).json()).toEqual({ removed: true });
      expect(await conn`SELECT count(*)::int AS n FROM alert_chats`).toEqual([{ n: 0 }]);
      expect(await status(d, ALICE)).toEqual({ status: "none" });
    });

    it("asks for a wallet webhook sync after a link or a removal, never after a no-op", async () => {
      const walletsChanged = vi.fn();
      const d = deps({ walletsChanged });
      await link(d, ALICE, CHAT, "@alice_tg");
      expect(walletsChanged).toHaveBeenCalledTimes(1);
      await handleForget(request("DELETE", { scope: "all" }, await privyToken(BOB)), d);
      expect(walletsChanged).toHaveBeenCalledTimes(1);
      await handleForget(request("DELETE", { scope: "wallet" }, await privyToken(ALICE)), d);
      expect(walletsChanged).toHaveBeenCalledTimes(2);
    });

    it("requires a valid Privy access token on every method", async () => {
      const d = deps();
      const bad = [
        undefined,
        "not-a-jwt",
        await privyToken(ALICE, { exp: Math.floor(Date.now() / 1000) - 60 }),
        await privyToken(ALICE, { aud: "someotherapp0000000000000" }),
        await privyToken(ALICE, { iss: "evil.example" }),
        `${(await privyToken(ALICE)).slice(0, -4)}AAAA`,
      ];
      for (const bearer of bad) {
        expect((await handleCreateSetup(request("POST", setup, bearer), d)).status).toBe(401);
        expect((await handleSetupStatus(request("GET", undefined, bearer), d)).status).toBe(401);
        expect((await handleForget(request("DELETE", { scope: "all" }, bearer), d)).status).toBe(401);
        expect((await handleConfirm(request("POST", { code: "123456" }, bearer, "/api/alerts/personal/confirm"), d)).status).toBe(401);
      }
      const legacy = new Request("http://localhost/api/alerts/personal", { method: "GET", headers: { "x-alerts-manage": token(1) } });
      expect((await handleSetupStatus(legacy, d)).status).toBe(401);

      const good = await privyToken(ALICE);
      expect((await handleSetupStatus(request("GET", undefined, good), deps({ verify: null }))).status).toBe(503);
      const down = deps({ verify: async () => Promise.reject(new Error("jwks down")) });
      expect((await handleCreateSetup(request("POST", setup, good), down)).status).toBe(503);
      expect(await conn`SELECT count(*)::int AS n FROM alert_setups`).toEqual([{ n: 0 }]);
    });

    it("keeps one setup per account, removes a wallet from it and expires the link 10 minutes after creation", async () => {
      const d = deps();
      const first = await create(d, ALICE);
      const second = await create(d, ALICE, { ...setup, rwaIds: [] });
      expect(await conn`SELECT count(*)::int AS n FROM alert_setups`).toEqual([{ n: 1 }]);
      expect(await respond(bot(), CHAT, startArg(first.link))).toMatch(/expired or was already used/);
      await handleForget(request("DELETE", { scope: "wallet" }, await privyToken(ALICE)), d);
      expect(await conn`SELECT count(*)::int AS n FROM alert_setups`).toEqual([{ n: 0 }]);
      expect(await respond(bot(), CHAT, startArg(second.link))).toMatch(/expired or was already used/);

      const third = startArg((await create(d, ALICE)).link);
      clock = NOW + 9 * 60_000;
      codeFrom(await respond(bot(), CHAT, third, "@alice_tg"));
      clock = NOW + SETUP_TTL_MS + 1;
      expect(await respond(bot(), HOLDER, third, "@other")).toMatch(/expired or was already used/);
      expect(await status(d, ALICE)).toEqual({ status: "pending", awaitingCode: true, telegram: "@alice_tg" });

      clock = NOW;
      await create(d, ALICE);
      clock = NOW + SETUP_TTL_MS + 1;
      expect(await respond(bot(), CHAT, startArg(`https://t.me/x?start=${token(13)}`))).toMatch(/expired or was already used/);
      expect(await conn`SELECT count(*)::int AS n FROM alert_chats`).toEqual([{ n: 0 }]);
      expect(await run(NOW + SETUP_TTL_MS + 1)).toMatchObject({ expiredPending: 1 });
      expect(await conn`SELECT count(*)::int AS n FROM alert_setups`).toEqual([{ n: 0 }]);
    });

    it("expires the code 10 minutes after Start", async () => {
      const d = deps();
      const code = codeFrom(await respond(bot(), CHAT, startArg((await create(d, ALICE)).link), "@alice_tg"));
      clock = NOW + LINK_CODE_TTL_MS + 1;
      expect(await status(d, ALICE)).toEqual({ status: "none" });
      expect((await confirm(d, ALICE, code)).status).toBe(410);
      expect(await owners()).toEqual([]);
    });

    it("validates input", async () => {
      const d = deps();
      const bearer = await privyToken(ALICE);
      expect((await handleCreateSetup(request("POST", { ...setup, rwaIds: ["apple"] }, bearer), d)).status).toBe(404);
      expect((await handleCreateSetup(request("POST", { ...setup, rwaIds: [], wallet: null }, bearer), d)).status).toBe(400);
      expect((await handleCreateSetup(request("POST", { ...setup, rwaIds: filler.map((a) => a.rwaId).concat("nvidia") }, bearer), d)).status).toBe(400);
      expect((await handleCreateSetup(request("POST", { ...setup, wallet: "not-a-wallet" }, bearer), d)).status).toBe(400);
      expect((await handleCreateSetup(request("POST", { ...setup, thresholdBps: 5 }, bearer), d)).status).toBe(400);
      expect((await handleCreateSetup(request("POST", { ...setup, chatId: 1 }, bearer), d)).status).toBe(400);
      expect((await handleCreateSetup(request("POST", { ...setup, privyUserId: BOB }, bearer), d)).status).toBe(400);
      expect((await handleCreateSetup(request("POST", setup, bearer), deps({ config: null }))).status).toBe(503);
      expect((await handleForget(request("DELETE", { scope: "everything" }, bearer), d)).status).toBe(400);
      for (const code of ["12345", "1234567", "12345a", "123 456", 123456]) {
        expect((await handleConfirm(request("POST", { code }, bearer, "/api/alerts/personal/confirm"), d)).status).toBe(400);
      }
      expect((await handleConfirm(request("POST", { code: "123456", chatId: CHAT }, bearer, "/api/alerts/personal/confirm"), d)).status).toBe(400);
      expect(await conn`SELECT count(*)::int AS n FROM alert_setups`).toEqual([{ n: 0 }]);
    });

    it("does not let a leaked link bind someone else's chat: the code goes to that chat and only the owner's session can submit", async () => {
      const d = deps();
      const leaked = startArg((await create(d, ALICE)).link);
      const attackerCode = codeFrom(await respond(bot(), HOLDER, leaked, "@mallory"));
      expect(await status(d, ALICE)).toEqual({ status: "pending", awaitingCode: true, telegram: "@mallory" });
      expect((await confirm(d, BOB, attackerCode)).status).toBe(404);
      expect(await owners()).toEqual([]);

      const ownCode = codeFrom(await respond(bot(), CHAT, leaked, "@alice_tg"));
      expect(await status(d, ALICE)).toEqual({ status: "pending", awaitingCode: true, telegram: "@alice_tg" });
      if (attackerCode !== ownCode) expect((await confirm(d, ALICE, attackerCode)).status).toBe(400);
      expect((await confirm(d, ALICE, ownCode)).status).toBe(200);
      expect(await owners()).toEqual([{ chat: String(CHAT), user: ALICE, name: "@alice_tg", wallet: WALLET }]);
    });

    it("never binds a victim who taps an attacker's link without the victim's code, and locks after 5 wrong codes", async () => {
      const d = deps();
      const reply = await respond(bot(), CHAT, startArg((await create(d, BOB, { ...setup, wallet: null })).link), "@victim");
      expect(reply).toContain("If you did not start this, ignore it.");
      const victimCode = codeFrom(reply);
      expect(await status(d, ALICE)).toEqual({ status: "none" });

      const wrong = wrongCode(victimCode);
      for (const remaining of [4, 3, 2, 1]) {
        const response = await confirm(d, BOB, wrong);
        expect(response.status).toBe(400);
        expect(await response.json()).toEqual({ error: `Wrong code. ${remaining} ${remaining === 1 ? "try" : "tries"} left.` });
      }
      expect((await confirm(d, BOB, wrong)).status).toBe(429);
      expect((await confirm(d, BOB, victimCode)).status).toBe(429);
      expect(await status(d, BOB)).toEqual({ status: "pending", awaitingCode: false, telegram: null });
      expect(await owners()).toEqual([]);
    });

    it("rate limits confirm attempts per account", async () => {
      const d = deps({ confirmLimiter: createIpRateLimiter({ capacity: 2, refillPerMinute: 1 }) });
      expect((await confirm(d, ALICE, "123456")).status).toBe(404);
      expect((await confirm(d, ALICE, "123456")).status).toBe(404);
      expect((await confirm(d, ALICE, "123456")).status).toBe(429);
      expect((await confirm(d, BOB, "123456")).status).toBe(404);
    });

    it("moves an account to a new chat, carries its settings and tells both chats", async () => {
      const d = deps();
      await link(d, ALICE, CHAT, "@alice_old");
      await respond(bot(), CHAT, "/quiet 22-7");
      telegram.sent.length = 0;

      await link(d, ALICE, HOLDER, "@alice_new", { ...setup, rwaIds: ["tesla"] });
      expect(telegram.sent.map((m) => [m.chatId, m.text.split("\n")[0]])).toEqual([
        [CHAT, UNLINKED],
        [HOLDER, "Linked to your Parallax account. Personal alerts are on."],
      ]);
      expect(await owners()).toEqual([{ chat: String(HOLDER), user: ALICE, name: "@alice_new", wallet: WALLET }]);
      expect(await conn`SELECT count(*)::int AS n FROM alert_follows WHERE chat_id = ${CHAT}`).toEqual([{ n: 0 }]);
      expect(await respond(bot(), HOLDER, "/list")).toContain("Quiet hours  22-7 America/New_York");
      expect(await status(d, ALICE)).toMatchObject({ status: "linked", telegram: "@alice_new", followed: ["TSLA"] });
    });

    it("refuses a chat linked to another account, at Start and at confirm, until /stop", async () => {
      const d = deps();
      await link(d, ALICE, CHAT, "@alice_tg");
      const bobLink = startArg((await create(d, BOB, { ...setup, wallet: null })).link);
      expect(await respond(bot(), CHAT, bobLink, "@alice_tg")).toBe(CHAT_TAKEN);
      expect(await status(d, BOB)).toEqual({ status: "pending", awaitingCode: false, telegram: null });

      const bobCode = codeFrom(await respond(bot(), HOLDER, bobLink, "@holder"));
      await link(d, ALICE, HOLDER, "@holder");
      expect(await owners()).toEqual([{ chat: String(HOLDER), user: ALICE, name: "@holder", wallet: WALLET }]);
      const taken = await confirm(d, BOB, bobCode);
      expect(taken.status).toBe(409);
      expect(await owners()).toEqual([{ chat: String(HOLDER), user: ALICE, name: "@holder", wallet: WALLET }]);

      await respond(bot(), HOLDER, "/stop");
      expect(await status(d, ALICE)).toEqual({ status: "none" });
      expect((await confirm(d, BOB, bobCode)).status).toBe(200);
      expect(await owners()).toEqual([{ chat: String(HOLDER), user: BOB, name: "@holder", wallet: null }]);
    });

    it("lets several chats watch the same public wallet", async () => {
      const d = deps();
      expect(await respond(bot(), HOLDER, `/wallet ${WALLET}`)).toMatch(/linked, read only/);
      await link(d, ALICE, CHAT, "@alice_tg");
      expect(await respond(bot(), 99, `/wallet ${WALLET}`)).toMatch(/linked, read only/);
      expect(await owners()).toEqual([
        { chat: "77", user: null, name: null, wallet: WALLET },
        { chat: "99", user: null, name: null, wallet: WALLET },
        { chat: String(CHAT), user: ALICE, name: "@alice_tg", wallet: WALLET },
      ]);
    });
  });

  describe("account link constraints", () => {
    it("allows one chat per account and one live setup per account", async () => {
      await conn`INSERT INTO alert_chats (chat_id, privy_user_id) VALUES (1, ${ALICE})`;
      await expect(conn`INSERT INTO alert_chats (chat_id, privy_user_id) VALUES (2, ${ALICE})`).rejects.toMatchObject({ code: "23505", constraint_name: "alert_chats_privy_user_key" });
      await expect(conn`INSERT INTO alert_chats (chat_id, privy_user_id) VALUES (4, 'alice')`).rejects.toMatchObject({ code: "23514" });
      await conn`INSERT INTO alert_chats (chat_id, wallet) VALUES (5, ${WALLET}), (6, ${WALLET})`;
      expect(await conn`SELECT count(*)::int AS n FROM alert_chats WHERE privy_user_id IS NULL`).toEqual([{ n: 2 }]);

      const setupRow = (hash: string, user: string | null) => conn`
        INSERT INTO alert_setups (link_token_hash, privy_user_id, creator_hash, rwa_ids, threshold_bps, direction, digest, weekend, expires_at)
        VALUES (${hash}, ${user}, 'c', '{nvidia}', 100, 'both', false, false, now())`;
      await setupRow("a".repeat(64), ALICE);
      await expect(setupRow("b".repeat(64), ALICE)).rejects.toMatchObject({ code: "23505", constraint_name: "alert_setups_privy_user_key" });
      await expect(setupRow("c".repeat(64), null)).rejects.toMatchObject({ code: "23502" });
      await expect(conn`UPDATE alert_setups SET pending_chat_id = 1`).rejects.toMatchObject({ code: "23514" });
      expect(await conn`SELECT column_name FROM information_schema.columns WHERE table_schema = current_schema() AND column_name = 'manage_token_hash'`).toEqual([]);
    });
  });

  describe("cron run", () => {
    it("fires once per followed or held company on a tradable gap, then re-arms", async () => {
      await respond(bot(), CHAT, "/follow NVDA");
      await respond(bot(), HOLDER, `/wallet ${WALLET}`);
      await insertSnapshots(conn, [snap(NVDAX, "nvidia", NOW - 60_000, -1.24), snap(TSLAX, "tesla", NOW - 60_000, 2.5)]);

      expect(await run(NOW)).toMatchObject({ followFired: 2 });
      const mine = telegram.sent.find((m) => m.chatId === CHAT)!;
      expect(mine.text).toContain("<b>NVDA ▼ -1.24%</b> · NVDA\n<pre>Token  $133.40  per share\nReal   $135.07  per share</pre>");
      expect(mine.text).toContain("NYSE open · tradable gap");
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
          "<i>Token data by Coingecko · /digest off stops this message.</i>",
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
