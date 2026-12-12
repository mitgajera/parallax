import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { insertSnapshots, syncRegistry, type SnapshotRow } from "@/lib/db/repo";
import { connectTestDb, resetTables } from "@/lib/db/test-db";
import type { Asset } from "@/lib/domain/types";
import type { EnhancedTransaction } from "@/lib/sources/helius/schemas";
import { TelegramError, type InlineKeyboard, type TelegramClient } from "@/lib/sources/telegram";
import { createIpRateLimiter } from "@/lib/trade/rate-limit";
import { subjectIndex } from "./run";
import { handleHeliusWebhook, MAX_TRADE_AGE_MS, MIN_INBOUND_USD, parseTransactions, processTransactions, tradeVerb, walletMoves, worthAlerting, type TradeAlertDeps } from "./trade-alerts";
import { pruneTradeNotices, TRADE_NOTICE_RETENTION_MS } from "./trade-repo";

const NOW = Date.parse("2026-12-09T16:00:00Z");
const SECRET = "h".repeat(40);
const SITE = "https://parallax.test";
const NVDAX = "Xsc9qvGR1efVDFGLrVsmkzv3qi45LTBjeUKSPmx9qEh";
const TSLAX = "XsDoVfqeBukxuZHWhdvWHBhgEHjGNst4MLodqsJHzoB";
const USDC = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
const WALLET = "9WzDXwBbmkg8ZTbNMqUxvQRAyrZzDsGYdLVL9zYtAWWM";
const OTHER = "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263";
const POOL = "So11111111111111111111111111111111111111112";
const SIG = `${"5".repeat(86)}ab`;
const SIG2 = `${"6".repeat(86)}ab`;

const registry: Asset[] = [
  { rwaId: "nvidia", name: "Nvidia <Corp>", ticker: "NVDA", assetClass: "stock", referenceSymbol: "NVDA", tokens: [{ coinId: "nvidia-x", symbol: "NVDAx", issuerId: "x", issuerName: "xStocks", mint: NVDAX }] },
  { rwaId: "tesla", name: "Tesla", ticker: "TSLA", assetClass: "stock", referenceSymbol: "TSLA", tokens: [{ coinId: "tesla-x", symbol: "TSLAx", issuerId: "x", issuerName: "xStocks", mint: TSLAX }] },
];
const subjects = subjectIndex(registry);
const tracked = (mint: string) => subjects.has(mint);

function swapTx(overrides: Partial<EnhancedTransaction> = {}): EnhancedTransaction {
  return {
    signature: SIG,
    timestamp: Math.floor(NOW / 1000) - 30,
    feePayer: WALLET,
    type: "SWAP",
    source: "JUPITER",
    tokenTransfers: [
      { fromUserAccount: WALLET, toUserAccount: POOL, mint: USDC, tokenAmount: 300 },
      { fromUserAccount: POOL, toUserAccount: WALLET, mint: NVDAX, tokenAmount: 2 },
    ],
    accountData: [
      { tokenBalanceChanges: [{ userAccount: WALLET, mint: NVDAX, rawTokenAmount: { tokenAmount: "200000000", decimals: 8 } }] },
      { tokenBalanceChanges: [{ userAccount: WALLET, mint: USDC, rawTokenAmount: { tokenAmount: "-300000000", decimals: 6 } }] },
    ],
    ...overrides,
  };
}

describe("walletMoves", () => {
  it("uses the raw balance change for a tracked mint and ignores untracked mints", () => {
    expect(walletMoves(swapTx(), WALLET, tracked)).toEqual([{ mint: NVDAX, direction: "in", amount: 2 }]);
    expect(walletMoves(swapTx(), OTHER, tracked)).toEqual([]);
  });

  it("falls back to transfer amounts and skips a net zero move", () => {
    const sent = swapTx({ type: "TRANSFER", accountData: [], tokenTransfers: [{ fromUserAccount: WALLET, toUserAccount: OTHER, mint: TSLAX, tokenAmount: 1.25 }] });
    expect(walletMoves(sent, WALLET, tracked)).toEqual([{ mint: TSLAX, direction: "out", amount: 1.25 }]);
    expect(walletMoves(sent, OTHER, tracked)).toEqual([{ mint: TSLAX, direction: "in", amount: 1.25 }]);
    const self = swapTx({ accountData: null, tokenTransfers: [{ fromUserAccount: WALLET, toUserAccount: WALLET, mint: NVDAX, tokenAmount: 3 }] });
    expect(walletMoves(self, WALLET, tracked)).toEqual([]);
  });
});

describe("tradeVerb and worthAlerting", () => {
  it("says bought or sold only for a swap the wallet paid for", () => {
    expect(tradeVerb(true, true, "in")).toBe("Bought");
    expect(tradeVerb(true, true, "out")).toBe("Sold");
    expect(tradeVerb(true, false, "in")).toBe("Received");
    expect(tradeVerb(true, false, "out")).toBe("Sent");
    expect(tradeVerb(false, true, "in")).toBe("Received");
  });

  it("needs a fresh price and a minimum value for unsolicited inbound tokens", () => {
    const mark = { multiplier: 1.5, tokenPriceUsd: 10, observedAt: NOW - 60_000 };
    expect(worthAlerting({ mint: NVDAX, direction: "in", amount: 2 }, mark, NOW)).toBe(true);
    expect(worthAlerting({ mint: NVDAX, direction: "in", amount: (MIN_INBOUND_USD - 1) / 15 }, mark, NOW)).toBe(false);
    expect(worthAlerting({ mint: NVDAX, direction: "in", amount: 100 }, undefined, NOW)).toBe(false);
    expect(worthAlerting({ mint: NVDAX, direction: "in", amount: 100 }, { ...mark, observedAt: NOW - 25 * 60 * 60 * 1000 }, NOW)).toBe(false);
    expect(worthAlerting({ mint: NVDAX, direction: "in", amount: 100 }, { ...mark, tokenPriceUsd: 0 }, NOW)).toBe(false);
  });
});

describe("parseTransactions", () => {
  it("keeps valid, successful, recent, unique transactions and ignores everything else", () => {
    const body = [
      swapTx(),
      swapTx(),
      { ...swapTx({ signature: SIG2 }), transactionError: { InstructionError: [0, "Custom"] } },
      swapTx({ signature: SIG2, timestamp: Math.floor((NOW - MAX_TRADE_AGE_MS) / 1000) - 10 }),
      { signature: "short", timestamp: 1 },
      "garbage",
      { ...swapTx({ signature: SIG2 }), tokenTransfers: [{ mint: 42 }] },
    ];
    expect(parseTransactions(body, NOW).map((tx) => tx.signature)).toEqual([SIG]);
    expect(parseTransactions({ not: "an array" }, NOW)).toEqual([]);
  });
});

function request(body: unknown, headers: Record<string, string> = {}): Request {
  return new Request("https://parallax.test/api/helius/webhook", {
    method: "POST",
    headers: { "content-type": "application/json", authorization: SECRET, ...headers },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
}

function fakeTelegram(): TelegramClient & { sent: { chatId: number; text: string; keyboard?: InlineKeyboard }[] } {
  const sent: { chatId: number; text: string; keyboard?: InlineKeyboard }[] = [];
  return { sent, sendMessage: vi.fn(async (chatId: number, text: string, keyboard?: InlineKeyboard) => void sent.push({ chatId, text, keyboard })) };
}

const roomy = () => createIpRateLimiter({ capacity: 100, refillPerMinute: 100 });

describe("handleHeliusWebhook", () => {
  const offline = (secret = SECRET) => {
    const tasks: (() => Promise<unknown>)[] = [];
    const deps = {
      db: null as never,
      telegram: fakeTelegram(),
      subjects,
      siteUrl: SITE,
      secret,
      chatLimiter: roomy(),
      globalLimiter: roomy(),
      now: () => NOW,
      defer: (task: () => Promise<unknown>) => void tasks.push(task),
    } satisfies TradeAlertDeps;
    return { deps, tasks };
  };

  it("rejects a missing, wrong or prefixed secret with 401 and leaves the body unread", async () => {
    const { deps, tasks } = offline();
    for (const authorization of [undefined, "wrong", `Bearer ${SECRET}`, SECRET.slice(1)]) {
      const req = request([swapTx()], authorization === undefined ? {} : { authorization });
      if (authorization === undefined) req.headers.delete("authorization");
      expect((await handleHeliusWebhook(req, deps)).status).toBe(401);
      expect(req.bodyUsed).toBe(false);
    }
    const short = request([swapTx()], { authorization: "short" });
    expect((await handleHeliusWebhook(short, offline("short").deps)).status).toBe(401);
    expect(short.bodyUsed).toBe(false);
    expect(tasks).toHaveLength(0);
  });

  it("accepts valid payloads with 200 and defers the work", async () => {
    const { deps, tasks } = offline();
    const response = await handleHeliusWebhook(request([swapTx()]), deps);
    expect(response.status).toBe(200);
    expect(tasks).toHaveLength(1);
  });

  it("answers 200 without work for unknown shapes and caps the body size", async () => {
    const { deps, tasks } = offline();
    expect((await handleHeliusWebhook(request({ hello: "world" }), deps)).status).toBe(200);
    expect((await handleHeliusWebhook(request("[1,2"), deps)).status).toBe(400);
    expect((await handleHeliusWebhook(request(`[${"0,".repeat(600_000)}0]`), deps)).status).toBe(413);
    expect(tasks).toHaveLength(0);
  });
});

const db = await connectTestDb("test_trade_alerts");

function snap(mint: string, rwaId: string, multiplier: number | null, tokenPriceUsd = 150): SnapshotRow {
  return {
    observedAt: NOW - 60_000,
    mint,
    rwaId,
    tokenPriceUsd,
    multiplier,
    liquidityUsd: 1_000_000,
    stockRefPrice: null,
    referenceSymbol: rwaId === "nvidia" ? "NVDA" : "TSLA",
    referencePrice: tokenPriceUsd,
    referenceObservedAt: NOW - 60_000,
    referenceSource: "finnhub",
    session: "open",
    closedReason: null,
    gapPct: 0,
    verdict: "premium",
    driftReason: null,
  };
}

describe.runIf(db)("wallet trade alerts end to end (requires local Postgres: pnpm db:up)", () => {
  const conn = db!;
  let telegram: ReturnType<typeof fakeTelegram>;
  const deps = (overrides: Partial<TradeAlertDeps> = {}): TradeAlertDeps => ({
    db: conn,
    telegram,
    subjects,
    siteUrl: SITE,
    secret: SECRET,
    chatLimiter: roomy(),
    globalLimiter: roomy(),
    now: () => NOW,
    defer: () => undefined,
    ...overrides,
  });
  const verified = async (chatId: number, wallet: string, extra: { quiet?: [number, number] } = {}) => {
    await conn`
      INSERT INTO alert_chats (chat_id, wallet, verified_wallet, wallet_verified_at, quiet_start, quiet_end)
      VALUES (${chatId}, ${wallet}, ${wallet}, ${new Date(NOW)}, ${extra.quiet?.[0] ?? null}, ${extra.quiet?.[1] ?? null})`;
  };

  beforeEach(async () => {
    await resetTables(conn);
    await conn`TRUNCATE alert_setups, alert_follows, alert_chats, wallet_trade_notices`;
    await syncRegistry(conn, registry);
    await insertSnapshots(conn, [snap(NVDAX, "nvidia", 1.5), snap(TSLAX, "tesla", null, 200)]);
    telegram = fakeTelegram();
  });
  afterAll(() => conn.end({ timeout: 5 }));

  it("sends one escaped message with the token amount, the share estimate and links, then dedupes", async () => {
    await verified(11, WALLET);
    await verified(12, OTHER);
    await conn`INSERT INTO alert_chats (chat_id, wallet) VALUES (13, NULL)`;
    const result = await processTransactions(deps(), [swapTx()]);
    expect(result).toMatchObject({ transactions: 1, matched: 1, sent: 1 });
    expect(telegram.sent).toHaveLength(1);
    const [message] = telegram.sent;
    expect(message.chatId).toBe(11);
    expect(message.text).toContain("<b>Bought 2 NVDAx</b> · Nvidia &lt;Corp&gt; (NVDA)");
    expect(message.text).toContain("<pre>Issuer  xStocks\nShares  ≈ 3</pre>");
    expect(message.text).toContain("9WzD…AWWM");
    expect(message.text).not.toContain("<Corp>");
    expect(message.keyboard).toEqual([[{ text: "View NVDA on Parallax", url: `${SITE}/asset/nvidia` }, { text: "Solscan", url: `https://solscan.io/tx/${SIG}` }]]);

    const again = await processTransactions(deps(), [swapTx()]);
    expect(again).toMatchObject({ matched: 1, sent: 0, skipped: 1 });
    expect(telegram.sent).toHaveLength(1);
  });

  it("delivers once when the same transaction is processed concurrently", async () => {
    await verified(11, WALLET);
    const results = await Promise.all([processTransactions(deps(), [swapTx()]), processTransactions(deps(), [swapTx()]), processTransactions(deps(), [swapTx()])]);
    expect(results.reduce((sum, r) => sum + r.sent, 0)).toBe(1);
    expect(telegram.sent).toHaveLength(1);
  });

  it("ignores wallets that are linked but not verified", async () => {
    await conn`INSERT INTO alert_chats (chat_id, wallet) VALUES (11, ${WALLET})`;
    expect(await processTransactions(deps(), [swapTx()])).toMatchObject({ matched: 0, sent: 0 });
    expect(telegram.sent).toHaveLength(0);
  });

  it("says received for the other side of a swap and sent or received for transfers, without a share estimate when unscaled", async () => {
    await verified(11, WALLET);
    await verified(12, OTHER);
    const transfer = swapTx({ type: "TRANSFER", feePayer: WALLET, accountData: [], tokenTransfers: [{ fromUserAccount: WALLET, toUserAccount: OTHER, mint: TSLAX, tokenAmount: 0.5 }] });
    await processTransactions(deps(), [transfer]);
    const byChat = new Map(telegram.sent.map((m) => [m.chatId, m.text]));
    expect(byChat.get(11)).toContain("<b>Sent 0.5 TSLAx</b>");
    expect(byChat.get(12)).toContain("<b>Received 0.5 TSLAx</b>");
    expect(byChat.get(12)).not.toContain("shares");

    telegram.sent.length = 0;
    const paidByOther = swapTx({ signature: SIG2, feePayer: OTHER, tokenTransfers: [{ fromUserAccount: OTHER, toUserAccount: WALLET, mint: NVDAX, tokenAmount: 20 }], accountData: [] });
    await processTransactions(deps(), [paidByOther]);
    expect(new Map(telegram.sent.map((m) => [m.chatId, m.text])).get(11)).toContain("<b>Received 20 NVDAx</b>");
  });

  it("drops unsolicited dust below the floor and inbound tokens without a fresh price", async () => {
    await verified(11, WALLET);
    const dust = swapTx({ type: "TRANSFER", feePayer: OTHER, accountData: [], tokenTransfers: [{ fromUserAccount: OTHER, toUserAccount: WALLET, mint: TSLAX, tokenAmount: 0.1 }] });
    expect(await processTransactions(deps(), [dust])).toMatchObject({ matched: 0, sent: 0 });
    await conn`DELETE FROM snapshots WHERE mint = ${TSLAX}`;
    const big = swapTx({ type: "TRANSFER", feePayer: OTHER, accountData: [], tokenTransfers: [{ fromUserAccount: OTHER, toUserAccount: WALLET, mint: TSLAX, tokenAmount: 1000 }] });
    expect(await processTransactions(deps(), [big])).toMatchObject({ matched: 0, sent: 0 });
    const paid = swapTx({ type: "TRANSFER", feePayer: WALLET, accountData: [], tokenTransfers: [{ fromUserAccount: OTHER, toUserAccount: WALLET, mint: TSLAX, tokenAmount: 0.1 }] });
    expect(await processTransactions(deps(), [paid])).toMatchObject({ matched: 1, sent: 1 });
  });

  it("ignores untracked mints", async () => {
    await verified(11, WALLET);
    const usdcOnly = swapTx({ tokenTransfers: [{ fromUserAccount: POOL, toUserAccount: WALLET, mint: USDC, tokenAmount: 5 }], accountData: [] });
    expect(await processTransactions(deps(), [usdcOnly])).toMatchObject({ matched: 0, sent: 0 });
  });

  it("respects quiet hours, then claims before taking a rate token and releases the claim on a miss", async () => {
    await verified(11, WALLET, { quiet: [10, 12] });
    expect(await processTransactions(deps(), [swapTx()])).toMatchObject({ matched: 1, sent: 0, skipped: 1 });
    expect(await conn`SELECT count(*)::int AS n FROM wallet_trade_notices`).toEqual([{ n: 0 }]);
    await conn`UPDATE alert_chats SET quiet_start = NULL, quiet_end = NULL`;
    const one = () => createIpRateLimiter({ capacity: 1, refillPerMinute: 1, now: () => 0 });
    expect(await processTransactions(deps({ chatLimiter: one() }), [swapTx(), swapTx({ signature: SIG2 })])).toMatchObject({ matched: 2, sent: 1, skipped: 1 });
    expect(await conn`SELECT signature FROM wallet_trade_notices`).toEqual([{ signature: SIG }]);
    expect(await processTransactions(deps({ globalLimiter: createIpRateLimiter({ capacity: 1, refillPerMinute: 1, now: () => 0 }) }), [swapTx({ signature: SIG2 })])).toMatchObject({ sent: 1 });
  });

  it("enforces the global send budget across chats", async () => {
    await verified(11, WALLET);
    await verified(12, OTHER);
    const transfer = swapTx({ type: "TRANSFER", feePayer: WALLET, accountData: [], tokenTransfers: [{ fromUserAccount: WALLET, toUserAccount: OTHER, mint: TSLAX, tokenAmount: 1 }] });
    const global = createIpRateLimiter({ capacity: 1, refillPerMinute: 1, now: () => 0 });
    expect(await processTransactions(deps({ globalLimiter: global }), [transfer])).toMatchObject({ matched: 2, sent: 1, skipped: 1 });
  });

  it("releases the dedupe claim when a send fails so a redelivery can retry", async () => {
    await verified(11, WALLET);
    const failing: TelegramClient = { sendMessage: vi.fn(async () => Promise.reject(new TelegramError(500, false))) };
    const errors = vi.spyOn(console, "error").mockImplementation(() => undefined);
    expect(await processTransactions(deps({ telegram: failing }), [swapTx()])).toMatchObject({ sent: 0, skipped: 1 });
    errors.mockRestore();
    expect(await conn`SELECT count(*)::int AS n FROM wallet_trade_notices`).toEqual([{ n: 0 }]);
    expect(await processTransactions(deps(), [swapTx()])).toMatchObject({ sent: 1 });
  });

  it("prunes old dedupe rows", async () => {
    await conn`INSERT INTO wallet_trade_notices (signature, chat_id, created_at) VALUES (${SIG}, 1, ${new Date(NOW - TRADE_NOTICE_RETENTION_MS - 1000)}), (${SIG2}, 1, ${new Date(NOW)})`;
    expect(await pruneTradeNotices(conn, NOW)).toBe(1);
    expect(await conn`SELECT signature FROM wallet_trade_notices`).toEqual([{ signature: SIG2 }]);
  });
});
