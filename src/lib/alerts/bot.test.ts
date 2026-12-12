import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { insertSnapshots, syncRegistry, type SnapshotRow } from "@/lib/db/repo";
import { connectTestDb, resetTables } from "@/lib/db/test-db";
import type { Asset } from "@/lib/domain/types";
import type { InlineKeyboard, TelegramBotClient } from "@/lib/sources/telegram";
import { createIpRateLimiter } from "@/lib/trade/rate-limit";
import { chatDisplayName, handleTelegramWebhook, parseCallback, reply, respond, type BotDeps } from "./bot";
import { BOT_COMMANDS } from "./commands";
import { ALERT_COOLDOWN_MS } from "./model";
import { createPendingAlert } from "./repo";
import { runAlerts, subjectIndex } from "./run";

const db = await connectTestDb("test_alert_bot");

const NOW = Date.parse("2026-12-09T16:00:00Z");
const NVDAX = "Xsc9qvGR1efVDFGLrVsmkzv3qi45LTBjeUKSPmx9qEh";
const TSLAX = "XsDoVfqeBukxuZHWhdvWHBhgEHjGNst4MLodqsJHzoB";
const EVILX = "Evi1111111111111111111111111111111111111111";
const CHAT = 5_123_456_789;
const OTHER_CHAT = 42;
const SECRET = "s".repeat(40);
const SITE = "https://parallax.test";

function company(rwaId: string, ticker: string, name: string, mint: string, symbol: string): Asset {
  return { rwaId, name, ticker, assetClass: "stock", referenceSymbol: ticker, tokens: [{ coinId: `${rwaId}-x`, symbol, issuerId: "x", issuerName: "xStocks", mint }] };
}

const registry: Asset[] = [
  company("nvidia", "NVDA", "Nvidia", NVDAX, "NVDAx"),
  company("tesla", "TSLA", "Tesla", TSLAX, "TSLAx"),
  company("evil", "EVIL", '<b>Evil & "Co"</b>', EVILX, "EVILx"),
];
const subjects = subjectIndex(registry);

function linkToken(n: number): string {
  return `${"B".repeat(40)}${String(n).padStart(3, "a")}`;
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
    referenceSymbol: rwaId.toUpperCase(),
    referencePrice: 135.07,
    referenceObservedAt: at,
    referenceSource: "finnhub",
    session: open ? "open" : "post",
    closedReason: null,
    gapPct,
    verdict: open ? "premium" : "drift",
    driftReason: open ? null : "post_market",
  };
}

interface Sent {
  chatId: number;
  text: string;
  keyboard?: InlineKeyboard;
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

describe("parseCallback", () => {
  it("accepts only the short, known actions", () => {
    expect(parseCallback("off:12")).toEqual({ kind: "off", id: 12 });
    expect(parseCallback("uf:BRK.A")).toEqual({ kind: "unfollow", ticker: "BRK.A" });
    expect(parseCallback("fl:NVDA")).toEqual({ kind: "follow", ticker: "NVDA" });
    expect(parseCallback("mute")).toEqual({ kind: "mute" });
    for (const bad of [undefined, "", "off:", "off:-1", "off:1234567890123456", "uf:nvda", "uf:<b>", "mute ", "stop", "status:1", "x".repeat(65)]) {
      expect(parseCallback(bad)).toBeNull();
    }
  });

  it("registers a short command menu Telegram accepts", () => {
    expect(BOT_COMMANDS.length).toBeLessThanOrEqual(100);
    for (const { command, description } of BOT_COMMANDS) {
      expect(command).toMatch(/^[a-z0-9_]{1,32}$/);
      expect(description.length).toBeGreaterThanOrEqual(3);
      expect(description.length).toBeLessThanOrEqual(256);
      expect(description).not.toMatch(/\u2014/);
    }
  });
});

describe.runIf(db)("bot (requires local Postgres: pnpm db:up)", () => {
  const conn = db!;
  let telegram: ReturnType<typeof fakeTelegram>;
  let clock = NOW;
  const bot = (chatLimiter = createIpRateLimiter({ capacity: 1000, refillPerMinute: 1000 })): BotDeps => ({
    db: conn,
    telegram,
    subjects,
    assets: registry,
    wallets: null,
    webhookSecret: SECRET,
    siteUrl: SITE,
    chatLimiter,
    now: () => clock,
  });
  const run = (now: number) => runAlerts({ db: conn, telegram, subjects, siteUrl: SITE }, now);

  beforeEach(async () => {
    await resetTables(conn);
    await conn`TRUNCATE alert_setups, alert_follows, alert_chats`;
    await syncRegistry(conn, registry);
    telegram = fakeTelegram();
    clock = NOW;
  });
  afterAll(() => conn.end({ timeout: 5 }));

  describe("commands", () => {
    it("onboards on /start with three short lines and buttons", async () => {
      const message = await reply(bot(), CHAT, "/start");
      expect(message.text.split("\n")).toHaveLength(4);
      expect(message.text).toContain("<b>Welcome to Parallax</b>");
      expect(message.text).toContain("drift, never a trade signal");
      expect(message.keyboard).toEqual([[{ text: "Help", callback_data: "help" }], [{ text: "Open alerts page", url: `${SITE}/alerts` }]]);
      expect((await reply(bot(), CHAT, "/start not-a-token")).keyboard).toEqual([[{ text: "Open alerts page", url: `${SITE}/alerts` }]]);
    });

    it("confirms a link-token start with settings and help buttons", async () => {
      await createPendingAlert(conn, { mint: NVDAX, direction: "discount", thresholdPct: 1, minSizeUsd: 0, tradeSizeUsd: null }, linkToken(1), NOW);
      const message = await reply(bot(), CHAT, `/start ${linkToken(1)}`);
      expect(message.text).toMatch(/^Alert #\d+ is on: NVDAx \(xStocks\) at least 1% below real NVDA/);
      expect(message.keyboard).toEqual([
        [
          { text: "My settings", callback_data: "status" },
          { text: "Help", callback_data: "help" },
        ],
      ]);
    });

    it("groups /help and answers unknown text with it", async () => {
      const help = await reply(bot(), CHAT, "/help");
      for (const section of ["<b>Watch</b>", "<b>Check now</b>", "<b>Tune</b>", "<b>Manage</b>"]) expect(help.text).toContain(section);
      expect(help.text).not.toMatch(/<(?!\/?b>|blockquote expandable>|\/blockquote>)/);
      expect(help.text.match(/<blockquote expandable>/g)).toHaveLength(4);
      expect(help.text).toContain("<blockquote expandable><b>Check now</b>\n/gaps · your companies now, tradable or drift\n/price NVDA · one company, token vs real</blockquote>");
      expect(help.keyboard?.[0]).toEqual([
        { text: "My settings", callback_data: "status" },
        { text: "Gaps now", callback_data: "gaps" },
      ]);
      expect(await respond(bot(), CHAT, "hello <script>")).toBe(help.text);
    });

    it("escapes company names from the registry in replies", async () => {
      expect(await respond(bot(), CHAT, "/follow EVIL")).toBe("Following EVIL (&lt;b&gt;Evil &amp; &quot;Co&quot;&lt;/b&gt;).");
      expect(await respond(bot(), CHAT, "/status")).toContain("<pre>Following    EVIL\n");
    });

    it("shows all settings on /status with quick buttons", async () => {
      await respond(bot(), CHAT, "/follow NVDA");
      await respond(bot(), CHAT, "/quiet 22-7");
      const status = await reply(bot(), CHAT, "/status");
      expect(status.text).toBe(
        [
          "<b>Your Parallax settings</b>",
          "<pre>Following    NVDA",
          "Threshold    100 bps (1.00%)",
          "Direction    above or below real",
          "Quiet hours  22-7 America/New_York",
          "Wallet       none",
          "Digest       off",
          "Weekend      off</pre>",
          "Gap alerts fire on tradable gaps only.",
        ].join("\n"),
      );
      expect(status.keyboard).toEqual([
        [
          { text: "Gaps now", callback_data: "gaps" },
          { text: "Mute 1 hour", callback_data: "mute" },
        ],
        [{ text: "Open alerts page", url: `${SITE}/alerts` }],
      ]);
    });

    it("lists current gaps for followed companies, tradable vs drift, and never invents missing ones", async () => {
      expect(await respond(bot(), CHAT, "/gaps")).toMatch(/do not follow any company yet/);
      await respond(bot(), CHAT, "/follow NVDA");
      await respond(bot(), CHAT, "/follow TSLA");
      await respond(bot(), CHAT, "/follow EVIL");
      await insertSnapshots(conn, [snap(NVDAX, "nvidia", NOW - 60_000, -1.24), snap(TSLAX, "tesla", NOW - 60_000, 0.4, false), snap(EVILX, "evil", NOW - 20 * 60_000, 9)]);
      const gaps = await reply(bot(), CHAT, "/now");
      expect(gaps.text).toContain("<b>Your companies now</b>\nNYSE open · tradable gaps\n");
      expect(gaps.text).toContain("<pre>        Token       Gap\nNVDA  $133.40  ▼ -1.24%  tradable\nTSLA  $133.40  ▲ +0.40%  drift\nEVIL  no fresh price</pre>");
      expect(gaps.text).toContain("<i>11:00 AM ET · Token data by CoinGecko</i>");
      expect(gaps.text).not.toContain("9.00%");
      expect(gaps.keyboard?.at(-1)).toEqual([{ text: "Refresh", callback_data: "gaps" }]);
    });

    it("shows one company on /price, with suggestions from the verified registry only", async () => {
      await insertSnapshots(conn, [snap(NVDAX, "nvidia", NOW - 60_000, -1.24)]);
      const price = await reply(bot(), CHAT, "/price nvda");
      expect(price.text).toBe(
        [
          "<b>NVDA</b> · Nvidia",
          "NYSE open · tradable gaps",
          "<pre>           Token       Gap  Liq",
          "xStocks  $133.40  ▼ -1.24%  $1M",
          "Real     $135.07</pre>",
          "<i>11:00 AM ET · Token data by CoinGecko · Not financial advice</i>",
        ].join("\n"),
      );
      expect(price.keyboard).toEqual([
        [
          { text: "Trade on Parallax", url: `${SITE}/trade/${NVDAX}?side=buy` },
          { text: "View chart", url: `${SITE}/asset/nvidia` },
        ],
        [{ text: "Follow NVDA", callback_data: "fl:NVDA" }],
      ]);
      expect(await respond(bot(), CHAT, "/price TSL")).toBe("TSL is not a verified company on Parallax. Did you mean TSLA?");
      expect(await respond(bot(), CHAT, "/price")).toBe("Send a ticker, for example /price NVDA.");
      expect(await respond(bot(), CHAT, "/price TSLA")).toContain("No fresh price for TSLA in the last 10 minutes.");
    });

    it("mutes gap alerts for one hour without touching other settings", async () => {
      expect(await respond(bot(), CHAT, "/mute")).toMatch(/no gap alerts to mute/);
      await respond(bot(), CHAT, "/follow NVDA");
      expect(await respond(bot(), CHAT, "/mute")).toBe("Gap alerts paused until 12:00 PM ET. Digest and Weekend Signal messages still arrive.");
      await insertSnapshots(conn, [snap(NVDAX, "nvidia", NOW, -2)]);
      expect(await run(NOW + 60_000)).toMatchObject({ followFired: 0 });
      await insertSnapshots(conn, [snap(NVDAX, "nvidia", NOW + ALERT_COOLDOWN_MS, -2)]);
      expect(await run(NOW + ALERT_COOLDOWN_MS + 60_000)).toMatchObject({ followFired: 1 });
    });

    it("explains that a wallet-held company keeps alerting after unfollow", async () => {
      await conn`INSERT INTO alert_chats (chat_id) VALUES (${CHAT})`;
      await conn`INSERT INTO alert_follows (chat_id, rwa_id, held) VALUES (${CHAT}, 'tesla', true)`;
      expect(await respond(bot(), CHAT, "/unfollow TSLA")).toBe("TSLA is in your linked wallet, so its alerts continue. /wallet off stops wallet alerts.");
    });
  });

  describe("callback buttons", () => {
    let nextId = 1;
    function press(data: string, opts: { chatId?: number; fromId?: number; type?: string; secret?: string | null } = {}): Request {
      const chatId = opts.chatId ?? CHAT;
      const secret = opts.secret === undefined ? SECRET : opts.secret;
      return new Request("http://localhost/api/telegram/webhook", {
        method: "POST",
        headers: { "content-type": "application/json", ...(secret ? { "x-telegram-bot-api-secret-token": secret } : {}) },
        body: JSON.stringify({
          update_id: nextId,
          callback_query: {
            id: `q${nextId++}`,
            from: { id: opts.fromId ?? chatId, is_bot: false, first_name: "x" },
            message: { message_id: 9, chat: { id: chatId, type: opts.type ?? "private" }, date: 1 },
            data,
          },
        }),
      });
    }

    async function alertFor(chatId: number, n: number): Promise<number> {
      await createPendingAlert(conn, { mint: NVDAX, direction: "discount", thresholdPct: 1, minSizeUsd: 0, tradeSizeUsd: null }, linkToken(n), NOW);
      return Number(/#(\d+)/.exec(await respond(bot(), chatId, `/start ${linkToken(n)}`))![1]);
    }

    it("requires the webhook secret", async () => {
      expect((await handleTelegramWebhook(press("mute", { secret: null }), bot())).status).toBe(401);
      expect((await handleTelegramWebhook(press("mute", { secret: "x".repeat(40) }), bot())).status).toBe(401);
      expect(telegram.answers).toEqual([]);
    });

    it("only acts in the sender's own private chat", async () => {
      const mine = await alertFor(CHAT, 1);
      await handleTelegramWebhook(press(`off:${mine}`, { fromId: OTHER_CHAT }), bot());
      await handleTelegramWebhook(press(`off:${mine}`, { type: "group" }), bot());
      expect(telegram.answers).toEqual([]);
      expect(await conn`SELECT status FROM alerts WHERE id = ${mine}`).toEqual([{ status: "active" }]);
    });

    it("re-checks ownership in the database before turning an alert off", async () => {
      const theirs = await alertFor(OTHER_CHAT, 2);
      const mine = await alertFor(CHAT, 3);
      await handleTelegramWebhook(press(`off:${theirs}`), bot());
      expect(telegram.answers.at(-1)?.text).toBe(`Alert #${theirs} is already off.`);
      expect(await conn`SELECT status FROM alerts WHERE id = ${theirs}`).toEqual([{ status: "active" }]);

      await handleTelegramWebhook(press(`off:${mine}`), bot());
      expect(telegram.answers.at(-1)?.text).toBe(`Alert #${mine} is off.`);
      expect(await conn`SELECT status FROM alerts WHERE id = ${mine}`).toEqual([{ status: "stopped" }]);
      expect(telegram.sent).toEqual([]);
    });

    it("follows, unfollows and mutes through the verified registry for this chat only", async () => {
      await handleTelegramWebhook(press("fl:NVDA"), bot());
      expect(telegram.answers.at(-1)?.text).toBe("Following NVDA (Nvidia).");
      await handleTelegramWebhook(press("uf:NVDA", { chatId: OTHER_CHAT }), bot());
      expect(telegram.answers.at(-1)?.text).toBe("You do not follow NVDA.");
      expect(await conn`SELECT chat_id FROM alert_follows`).toEqual([{ chat_id: String(CHAT) }]);
      await handleTelegramWebhook(press("mute"), bot());
      expect(telegram.answers.at(-1)?.text).toMatch(/^Gap alerts paused until 12:00 PM ET/);
      await handleTelegramWebhook(press("uf:NVDA"), bot());
      expect(telegram.answers.at(-1)?.text).toBe("Stopped following NVDA.");
      await handleTelegramWebhook(press("uf:AAPL"), bot());
      expect(telegram.answers.at(-1)?.text).toBe("AAPL is not a verified company on Parallax.");
    });

    it("replies with a message for help, status and gaps", async () => {
      await handleTelegramWebhook(press("status"), bot());
      expect(telegram.answers).toEqual([{ id: expect.any(String), text: undefined }]);
      expect(telegram.sent).toEqual([{ chatId: CHAT, text: `You have no active alerts. Create one at ${SITE}/alerts or send /follow NVDA.` }]);
      await handleTelegramWebhook(press("help"), bot());
      expect(telegram.sent.at(-1)?.text).toContain("<b>Watch</b>");
    });

    it("answers unknown buttons without acting, and drops oversized data", async () => {
      await handleTelegramWebhook(press("off:1;DROP TABLE alerts"), bot());
      expect(telegram.answers.at(-1)?.text).toBe("That button no longer works. Send /help.");
      await handleTelegramWebhook(press("x".repeat(65)), bot());
      expect(telegram.answers).toHaveLength(1);
    });

    it("shares the per-chat rate limit with messages", async () => {
      const limiter = createIpRateLimiter({ capacity: 1, refillPerMinute: 1 });
      await handleTelegramWebhook(press("help"), bot(limiter));
      await handleTelegramWebhook(press("help"), bot(limiter));
      expect(telegram.answers).toHaveLength(2);
      expect(telegram.answers[1].text).toBe("Too many taps. Try again in a minute.");
      expect(telegram.sent).toHaveLength(1);
    });
  });
});

describe("chatDisplayName", () => {
  it("prefers a valid username, else a cleaned first name", () => {
    expect(chatDisplayName({ username: "alice_tg", first_name: "Alice" })).toBe("@alice_tg");
    expect(chatDisplayName({ username: "a b", first_name: " Alice‮\u0007 " })).toBe("Alice (no username)");
    expect(chatDisplayName({ first_name: "@victim_handle" })).toBe("victim_handle (no username)");
    expect(chatDisplayName({ first_name: "x".repeat(200) })).toBe(`${"x".repeat(52)} (no username)`);
    expect(chatDisplayName({ first_name: "​" })).toBeNull();
    expect(chatDisplayName({})).toBeNull();
  });
});
