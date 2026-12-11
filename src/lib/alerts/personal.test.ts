import { describe, expect, it } from "vitest";
import type { Asset } from "@/lib/domain/types";
import { ALERT_COOLDOWN_MS, ALERT_SNAPSHOT_MAX_AGE_MS } from "./model";
import {
  digestLine,
  digestMessage,
  digestOpenAt,
  evaluateFollows,
  followAlertMessage,
  heldRwaIds,
  inQuietHours,
  parseCommand,
  parseQuiet,
  parseThreshold,
  parseToggle,
  parseWalletArg,
  resolveCompany,
  weekendLockedMessage,
  weekendScoredMessage,
  type ChatRule,
  type CompanyToken,
  type FollowState,
} from "./personal";

const WALLET = "9WzDXwBbmkg8ZTbNMqUxvQRAyrZzDsGYdLVL9zYtAWWM";
const ET = "America/New_York";
const at = (iso: string) => Date.parse(iso);

const assets: Asset[] = [
  {
    rwaId: "nvidia",
    name: "Nvidia",
    ticker: "NVDA",
    assetClass: "stock",
    referenceSymbol: "NVDA",
    tokens: [
      { coinId: "nvidia-xstock", symbol: "NVDAx", issuerId: "x", issuerName: "xStocks", mint: "Xsc9qvGR1efVDFGLrVsmkzv3qi45LTBjeUKSPmx9qEh" },
      { coinId: "nvda-ondo", symbol: "NVDAon", issuerId: "o", issuerName: "Ondo", mint: "OndoNvda1111111111111111111111111111111111" },
    ],
  },
  {
    rwaId: "brk-a",
    name: "Berkshire",
    ticker: "BRK.A",
    assetClass: "stock",
    referenceSymbol: "BRK.A",
    tokens: [{ coinId: "brk", symbol: "SHARED", issuerId: "x", issuerName: "xStocks", mint: "Brk1111111111111111111111111111111111111111" }],
  },
  {
    rwaId: "other",
    name: "Other",
    ticker: "OTH",
    assetClass: "stock",
    referenceSymbol: "OTH",
    tokens: [{ coinId: "oth", symbol: "SHARED", issuerId: "x", issuerName: "xStocks", mint: "Oth1111111111111111111111111111111111111111" }],
  },
  { rwaId: "noref", name: "No Ref", ticker: "NOREF", assetClass: "stock", referenceSymbol: null, tokens: [] },
];

describe("command parsing", () => {
  it("splits the command, strips the bot name and keeps up to three arguments", () => {
    expect(parseCommand("/follow nvda")).toEqual({ command: "follow", args: ["nvda"] });
    expect(parseCommand("  /Threshold@ParallaxAlertsBot 50   below ")).toEqual({ command: "threshold", args: ["50", "below"] });
    expect(parseCommand("/list")).toEqual({ command: "list", args: [] });
    expect(parseCommand("/quiet 22-7 Europe/Berlin")).toEqual({ command: "quiet", args: ["22-7", "Europe/Berlin"] });
    expect(parseCommand("/a b c d e")).toBeNull();
    expect(parseCommand("hello")).toBeNull();
    expect(parseCommand("/fo-llow x")).toBeNull();
  });

  it("validates thresholds in whole basis points with an optional direction", () => {
    expect(parseThreshold(["50"])).toEqual({ ok: true, value: { bps: 50, direction: null } });
    expect(parseThreshold(["2000", "above"])).toEqual({ ok: true, value: { bps: 2000, direction: "premium" } });
    expect(parseThreshold(["10", "BELOW"])).toEqual({ ok: true, value: { bps: 10, direction: "discount" } });
    expect(parseThreshold(["75", "both"])).toEqual({ ok: true, value: { bps: 75, direction: "both" } });
    for (const bad of [[], ["9"], ["2001"], ["50.5"], ["-50"], ["1e2"], ["abc"], ["50", "sideways"], ["50", "below", "x"]]) {
      expect(parseThreshold(bad).ok).toBe(false);
    }
  });

  it("validates on/off, wallets and quiet hours", () => {
    expect(parseToggle(["ON"])).toEqual({ ok: true, value: true });
    expect(parseToggle(["off"])).toEqual({ ok: true, value: false });
    expect(parseToggle(["yes"]).ok).toBe(false);
    expect(parseToggle([]).ok).toBe(false);

    expect(parseWalletArg([WALLET])).toEqual({ ok: true, value: WALLET });
    expect(parseWalletArg(["off"])).toEqual({ ok: true, value: null });
    expect(parseWalletArg(["not-a-wallet"]).ok).toBe(false);
    expect(parseWalletArg([WALLET.slice(0, -1) + "0"]).ok).toBe(false);
    expect(parseWalletArg([]).ok).toBe(false);

    expect(parseQuiet(["22-7"])).toEqual({ ok: true, value: { quiet: { start: 22, end: 7 }, timeZone: null } });
    expect(parseQuiet(["1-5", "Europe/London"])).toEqual({ ok: true, value: { quiet: { start: 1, end: 5 }, timeZone: "Europe/London" } });
    expect(parseQuiet(["off"])).toEqual({ ok: true, value: null });
    for (const bad of [["22-22"], ["24-7"], ["22"], ["22-7", "Mars/Base"], ["22-7", "'; DROP"], ["a-b"], []]) {
      expect(parseQuiet(bad).ok).toBe(false);
    }
  });

  it("resolves tickers only through the registry", () => {
    expect(resolveCompany("nvda", assets)).toMatchObject({ ok: true, value: { rwaId: "nvidia" } });
    expect(resolveCompany("NVDAx", assets)).toMatchObject({ ok: true, value: { rwaId: "nvidia" } });
    expect(resolveCompany("brk.a", assets)).toMatchObject({ ok: true, value: { rwaId: "brk-a" } });
    expect(resolveCompany("SHARED", assets)).toMatchObject({ ok: false, error: expect.stringMatching(/more than one/) });
    expect(resolveCompany("NOREF", assets)).toMatchObject({ ok: false, error: expect.stringMatching(/not a verified/) });
    expect(resolveCompany("AAPL", assets).ok).toBe(false);
    expect(resolveCompany("../etc", assets).ok).toBe(false);
    expect(resolveCompany(undefined, assets).ok).toBe(false);
  });
});

describe("quiet hours", () => {
  const night = { start: 22, end: 7 };

  it("wraps past midnight and follows US daylight saving time", () => {
    expect(inQuietHours(at("2026-03-08T06:30:00Z"), night, ET)).toBe(true);
    expect(inQuietHours(at("2026-03-08T10:30:00Z"), night, ET)).toBe(true);
    expect(inQuietHours(at("2026-03-08T11:30:00Z"), night, ET)).toBe(false);
    expect(inQuietHours(at("2026-03-07T11:30:00Z"), night, ET)).toBe(true);
    expect(inQuietHours(at("2026-11-01T11:30:00Z"), night, ET)).toBe(true);
    expect(inQuietHours(at("2026-11-01T12:30:00Z"), night, ET)).toBe(false);
    expect(inQuietHours(at("2026-12-11T03:00:00Z"), night, ET)).toBe(true);
    expect(inQuietHours(at("2026-12-11T02:59:00Z"), night, ET)).toBe(false);
  });

  it("handles a same-day window in another zone across its own DST change", () => {
    const early = { start: 1, end: 5 };
    expect(inQuietHours(at("2026-03-28T01:30:00Z"), early, "Europe/London")).toBe(true);
    expect(inQuietHours(at("2026-03-30T00:30:00Z"), early, "Europe/London")).toBe(true);
    expect(inQuietHours(at("2026-03-30T04:30:00Z"), early, "Europe/London")).toBe(false);
    expect(inQuietHours(at("2026-03-28T05:00:00Z"), early, "Europe/London")).toBe(false);
  });

  it("is never quiet without quiet hours", () => {
    expect(inQuietHours(at("2026-12-11T03:00:00Z"), null, ET)).toBe(false);
  });
});

describe("open digest timing", () => {
  it("is due from 15 to 2 minutes before the open, in EST and EDT", () => {
    expect(digestOpenAt(at("2026-03-06T14:15:00Z"), [])).toBe(at("2026-03-06T14:30:00Z"));
    expect(digestOpenAt(at("2026-03-09T13:15:00Z"), [])).toBe(at("2026-03-09T13:30:00Z"));
    expect(digestOpenAt(at("2026-03-09T13:27:59Z"), [])).toBe(at("2026-03-09T13:30:00Z"));
    expect(digestOpenAt(at("2026-03-09T13:14:59Z"), [])).toBeNull();
    expect(digestOpenAt(at("2026-03-09T13:28:00Z"), [])).toBeNull();
    expect(digestOpenAt(at("2026-03-09T14:15:00Z"), [])).toBeNull();
  });

  it("skips weekends and full holidays, and keeps the 9:30 open on half days", () => {
    expect(digestOpenAt(at("2026-12-12T14:15:00Z"), [])).toBeNull();
    expect(digestOpenAt(at("2026-12-25T14:15:00Z"), [{ date: "2026-12-25", tradingHours: null }])).toBeNull();
    expect(digestOpenAt(at("2026-11-27T14:20:00Z"), [{ date: "2026-11-27", tradingHours: { open: "09:30", close: "13:00" } }])).toBe(at("2026-11-27T14:30:00Z"));
  });
});

const NOW = at("2026-12-09T16:00:00Z");

function tok(overrides: Partial<CompanyToken> = {}): CompanyToken {
  return {
    mint: "Xsc9qvGR1efVDFGLrVsmkzv3qi45LTBjeUKSPmx9qEh",
    rwaId: "nvidia",
    ticker: "NVDA",
    tokenSymbol: "NVDAx",
    issuerName: "xStocks",
    gapPct: -1.24,
    verdict: "premium",
    driftReason: null,
    marketOpen: true,
    liquidityUsd: 1_000_000,
    tokenPriceUsd: 133.4,
    referencePrice: 135.07,
    observedAt: NOW - 60_000,
    ...overrides,
  };
}

function chat(overrides: Partial<ChatRule> = {}): ChatRule {
  return { chatId: 1, thresholdBps: 100, direction: "both", quiet: null, timeZone: ET, ...overrides };
}

function follow(overrides: Partial<FollowState> = {}): FollowState {
  return { chatId: 1, rwaId: "nvidia", armed: true, lastFiredAt: null, ...overrides };
}

function evaluate(rule: ChatRule, state: FollowState, tokens: CompanyToken[], now = NOW) {
  return evaluateFollows({ chats: new Map([[rule.chatId, rule]]), follows: [state], tokens: new Map([["nvidia", tokens]]), now });
}

describe("evaluateFollows", () => {
  it("fires per company on a tradable gap past the chat threshold in either direction", () => {
    expect(evaluate(chat(), follow(), [tok()]).fire).toHaveLength(1);
    expect(evaluate(chat(), follow(), [tok({ gapPct: 1.5 })]).fire).toHaveLength(1);
    expect(evaluate(chat({ thresholdBps: 150 }), follow(), [tok()]).fire).toEqual([]);
    expect(evaluate(chat({ direction: "premium" }), follow(), [tok()]).fire).toEqual([]);
    expect(evaluate(chat({ direction: "discount" }), follow(), [tok()]).fire).toHaveLength(1);
  });

  it("never fires on drift, a closed market, stale or missing data", () => {
    expect(evaluate(chat(), follow(), [tok({ verdict: "drift" })]).fire).toEqual([]);
    expect(evaluate(chat(), follow(), [tok({ marketOpen: false })]).fire).toEqual([]);
    expect(evaluate(chat(), follow(), [tok({ observedAt: NOW - ALERT_SNAPSHOT_MAX_AGE_MS - 1 })]).fire).toEqual([]);
    expect(evaluate(chat(), follow(), [tok({ gapPct: null })]).fire).toEqual([]);
    expect(evaluate(chat(), follow(), []).fire).toEqual([]);
  });

  it("picks the most liquid token that meets the rule", () => {
    const thin = tok({ mint: "thin", tokenSymbol: "NVDAon", gapPct: -3, liquidityUsd: 10_000 });
    const deep = tok({ gapPct: -1.1 });
    expect(evaluate(chat(), follow(), [thin, deep]).fire[0].token.mint).toBe(deep.mint);
    expect(evaluate(chat(), follow(), [thin, tok({ gapPct: -0.5 })]).fire[0].token.mint).toBe("thin");
  });

  it("keeps cooldown and armed state, and re-arms once the gap clears", () => {
    expect(evaluate(chat(), follow({ lastFiredAt: NOW - ALERT_COOLDOWN_MS + 1 }), [tok()]).fire).toEqual([]);
    expect(evaluate(chat(), follow({ lastFiredAt: NOW - ALERT_COOLDOWN_MS }), [tok()]).fire).toHaveLength(1);
    const disarmed = follow({ armed: false, lastFiredAt: NOW - 2 * ALERT_COOLDOWN_MS });
    expect(evaluate(chat(), disarmed, [tok()])).toEqual({ fire: [], rearm: [] });
    expect(evaluate(chat(), disarmed, [tok({ gapPct: -0.3 })]).rearm).toEqual([disarmed]);
    expect(evaluate(chat(), disarmed, [tok({ marketOpen: false, verdict: "drift" })]).rearm).toEqual([disarmed]);
    expect(evaluate(chat(), disarmed, [tok({ verdict: "drift" })]).rearm).toEqual([]);
  });

  it("holds alerts during quiet hours without disarming", () => {
    const quiet = chat({ quiet: { start: 10, end: 12 } });
    expect(evaluate(quiet, follow(), [tok()], at("2026-12-09T15:30:00Z"))).toEqual({ fire: [], rearm: [] });
    expect(evaluate(quiet, follow(), [tok({ observedAt: at("2026-12-09T17:29:00Z") })], at("2026-12-09T17:30:00Z")).fire).toHaveLength(1);
  });

  it("ignores follows of unknown chats", () => {
    expect(evaluateFollows({ chats: new Map(), follows: [follow()], tokens: new Map([["nvidia", [tok()]]]), now: NOW }).fire).toEqual([]);
  });
});

describe("personal messages", () => {
  it("lists fired companies with signed gaps and trade links", () => {
    const text = followAlertMessage([{ follow: follow(), token: tok() }], (t) => `https://p.test/trade/${t.mint}?side=buy`);
    expect(text).toContain("NVDA: NVDAx (xStocks) ▼ -1.24%, below real NVDA. Market open. Token $133.40 vs real $135.07.");
    expect(text).toContain("https://p.test/trade/Xsc9qvGR1efVDFGLrVsmkzv3qi45LTBjeUKSPmx9qEh?side=buy");
    expect(text).not.toMatch(/\u2014/);
  });

  it("labels digest gaps as drift and shows missing data as missing", () => {
    expect(digestLine("NVDA", [tok({ verdict: "drift", marketOpen: false })], NOW)).toBe("NVDA: ▼ -1.24% drift (NVDAx), not tradable until the open");
    expect(digestLine("NVDA", [tok({ observedAt: NOW - ALERT_SNAPSHOT_MAX_AGE_MS - 1 })], NOW)).toBe("NVDA: – no fresh price");
    expect(digestLine("NVDA", [tok({ driftReason: "implausible_gap" })], NOW)).toBe("NVDA: – no fresh price");
    const text = digestMessage(at("2026-12-09T14:30:00Z"), ["NVDA: ▲ +0.40% drift (NVDAx), not tradable until the open"]);
    expect(text.split("\n")[0]).toBe("NYSE opens in 15 min (9:30 AM ET). Your companies, token vs last real price:");
    expect(digestMessage(at("2026-12-09T14:30:00Z"), [])).toContain("/follow NVDA");
  });

  it("writes weekend lock and score messages", () => {
    const locked = weekendLockedMessage(at("2026-12-14T14:30:00Z"), 12, [{ ticker: "NVDA", tokenSymbol: "NVDAx", impliedMovePct: 0.84 }], "https://p.test/weekend");
    expect(locked).toContain("12 forecasts for the Monday open");
    expect(locked).toContain("NVDA (NVDAx): ▲ +0.84%");
    const scored = weekendScoredMessage(
      { scored: 10, directionHits: 7, medianAbsErrorPct: 0.31 },
      [{ ticker: "NVDA", tokenSymbol: "NVDAx", impliedMovePct: 0.84, actualMovePct: -0.2 }],
      "https://p.test/weekend",
    );
    expect(scored).toContain("direction right on 7 of 10 liquid tokens. Median miss 0.31%.");
    expect(scored).toContain("NVDA (NVDAx): ▲ +0.84% vs ▼ -0.20%");
  });

  it("maps wallet balances to verified companies only", () => {
    const index = new Map([["Xsc9qvGR1efVDFGLrVsmkzv3qi45LTBjeUKSPmx9qEh", "nvidia"], ["OndoNvda1111111111111111111111111111111111", "nvidia"], ["Brk1", "brk-a"]]);
    const balances = [
      { mint: "Xsc9qvGR1efVDFGLrVsmkzv3qi45LTBjeUKSPmx9qEh", amountRaw: 5n },
      { mint: "OndoNvda1111111111111111111111111111111111", amountRaw: 1n },
      { mint: "Brk1", amountRaw: 0n },
      { mint: "Lookalike", amountRaw: 100n },
    ];
    expect(heldRwaIds(balances, (mint) => index.get(mint))).toEqual(["nvidia"]);
  });
});
