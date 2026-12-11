import { describe, expect, it } from "vitest";
import {
  ALERT_COOLDOWN_MS,
  ALERT_OPPORTUNITY_MAX_AGE_MS,
  ALERT_SNAPSHOT_MAX_AGE_MS,
  alertMessage,
  describeRule,
  evaluateAlerts,
  type AlertOpportunity,
  type AlertRule,
  type AlertSnapshot,
} from "./model";

const NOW = Date.parse("2026-12-09T16:00:00Z");
const MINT = "Xsc9qvGR1efVDFGLrVsmkzv3qi45LTBjeUKSPmx9qEh";

function rule(overrides: Partial<AlertRule> = {}): AlertRule {
  return { id: 7, mint: MINT, direction: "discount", thresholdPct: 1, minSizeUsd: 0, tradeSizeUsd: null, armed: true, lastFiredAt: null, ...overrides };
}

function snap(overrides: Partial<AlertSnapshot> = {}): AlertSnapshot {
  return { mint: MINT, gapPct: -1.24, verdict: "premium", marketOpen: true, tokenPriceUsd: 133.4, referencePrice: 135.07, observedAt: NOW - 60_000, ...overrides };
}

function opp(overrides: Partial<AlertOpportunity> = {}): AlertOpportunity {
  return { mint: MINT, side: "buy_token", maxSizeUsd: 5_000, computedAt: NOW - 60_000, ...overrides };
}

function run(rules: AlertRule[], snapshot?: AlertSnapshot, opportunity?: AlertOpportunity) {
  return evaluateAlerts({
    rules,
    snapshots: new Map(snapshot ? [[MINT, snapshot]] : []),
    opportunities: new Map(opportunity ? [[MINT, opportunity]] : []),
    now: NOW,
  });
}

describe("evaluateAlerts", () => {
  it("fires a discount alert when the tradable gap crosses the threshold", () => {
    const result = run([rule()], snap(), opp());
    expect(result.fire).toHaveLength(1);
    expect(result.fire[0]).toMatchObject({ rule: { id: 7 }, fillableUsd: 5_000 });
    expect(result.rearm).toEqual([]);
  });

  it("fires premium alerts on positive gaps only", () => {
    expect(run([rule({ direction: "premium" })], snap()).fire).toEqual([]);
    expect(run([rule({ direction: "premium" })], snap({ gapPct: 1.5 })).fire).toHaveLength(1);
    expect(run([rule({ thresholdPct: 2 })], snap()).fire).toEqual([]);
  });

  it("never fires on drift, missing or stale data", () => {
    expect(run([rule()], snap({ verdict: "drift" })).fire).toEqual([]);
    expect(run([rule()], snap({ gapPct: null, verdict: null })).fire).toEqual([]);
    expect(run([rule()], snap({ observedAt: NOW - ALERT_SNAPSHOT_MAX_AGE_MS - 1 })).fire).toEqual([]);
    expect(run([rule()], snap({ observedAt: NOW + 5 * 60_000 })).fire).toEqual([]);
    expect(run([rule()]).fire).toEqual([]);
  });

  it("requires a fresh opportunity on the right side that fills the minimum size", () => {
    const sized = rule({ minSizeUsd: 5_000 });
    expect(run([sized], snap(), opp()).fire).toHaveLength(1);
    expect(run([sized], snap(), opp({ maxSizeUsd: 4_999 })).fire).toEqual([]);
    expect(run([sized], snap(), opp({ side: "sell_token" })).fire).toEqual([]);
    expect(run([sized], snap(), opp({ computedAt: NOW - ALERT_OPPORTUNITY_MAX_AGE_MS - 1 })).fire).toEqual([]);
    expect(run([sized], snap()).fire).toEqual([]);
  });

  it("stays disarmed after firing until the condition clears, then re-arms", () => {
    const fired = rule({ armed: false, lastFiredAt: NOW - 2 * ALERT_COOLDOWN_MS });
    expect(run([fired], snap()).fire).toEqual([]);
    expect(run([fired], snap()).rearm).toEqual([]);
    expect(run([fired], snap({ gapPct: -0.2 })).rearm).toEqual([7]);
    expect(run([fired], snap({ verdict: "drift", marketOpen: false })).rearm).toEqual([7]);
    expect(run([fired], snap({ verdict: "drift" })).rearm).toEqual([]);
    expect(run([fired], snap({ gapPct: null })).rearm).toEqual([]);
    expect(run([fired], snap({ observedAt: NOW - ALERT_SNAPSHOT_MAX_AGE_MS - 1 })).rearm).toEqual([]);
    expect(run([rule({ armed: false })], snap({ gapPct: -0.2 }), undefined).rearm).toEqual([7]);
  });

  it("waits out the cooldown even when re-armed", () => {
    expect(run([rule({ lastFiredAt: NOW - ALERT_COOLDOWN_MS + 1 })], snap()).fire).toEqual([]);
    expect(run([rule({ lastFiredAt: NOW - ALERT_COOLDOWN_MS })], snap()).fire).toHaveLength(1);
  });

  it("does not re-arm a size alert just because the size data is missing", () => {
    expect(run([rule({ armed: false, minSizeUsd: 1_000 })], snap()).rearm).toEqual([]);
    expect(run([rule({ armed: false, minSizeUsd: 1_000 })], snap(), opp({ maxSizeUsd: null })).rearm).toEqual([7]);
    expect(run([rule({ minSizeUsd: 1_000 })], snap(), opp({ maxSizeUsd: null })).fire).toEqual([]);
  });
});

describe("alert text", () => {
  const subject = { tokenSymbol: "NVDAx", issuerName: "xStocks", ticker: "NVDA" };

  it("describes a rule in plain words", () => {
    expect(describeRule(rule({ minSizeUsd: 5_000 }), subject)).toBe(
      "NVDAx (xStocks) at least 1% below real NVDA, while the market is open, if at least $5,000 can be filled net of costs",
    );
    expect(describeRule(rule({ direction: "premium", thresholdPct: 0.5 }), subject)).toBe("NVDAx (xStocks) at least 0.5% above real NVDA, while the market is open");
  });

  it("writes the Telegram message with prices, size and how to stop", () => {
    const [fired] = run([rule()], snap(), opp()).fire;
    expect(alertMessage(fired, subject, "https://parallax-v1.vercel.app/trade/X?side=buy")).toBe(
      [
        "Parallax alert #7",
        "NVDAx (xStocks) is 1.24% below real NVDA.",
        "Token $133.40 vs real $135.07 per share. Market open.",
        "Positive after costs up to about $5,000.",
        "Review the trade: https://parallax-v1.vercel.app/trade/X?side=buy",
        "Not financial advice. Reply /stop 7 to turn this alert off.",
      ].join("\n"),
    );
  });

  it("turns a sized rule into a buy-below or sell-above order the wallet still has to sign", () => {
    expect(describeRule(rule({ tradeSizeUsd: 500 }), subject)).toBe("Buy $500 of NVDAx (xStocks) at least 1% below real NVDA, while the market is open");
    expect(describeRule(rule({ direction: "premium", tradeSizeUsd: 250 }), subject)).toMatch(/^Sell \$250 of NVDAx/);

    const [fired] = run([rule({ tradeSizeUsd: 500 })], snap()).fire;
    const text = alertMessage(fired, subject, "https://p.test/trade/X?side=buy&size=500");
    expect(text).toContain("Your buy order: $500 of NVDAx.");
    expect(text).toContain("Tap to review and sign in your wallet. Nothing is bought automatically.\nhttps://p.test/trade/X?side=buy&size=500");
    expect(text).not.toContain("Review the trade");

    const [sell] = run([rule({ direction: "premium", tradeSizeUsd: 250 })], snap({ gapPct: 1.5 })).fire;
    expect(alertMessage(sell, subject, "u")).toContain("Nothing is sold automatically.");
  });

  it("never fires a sized order on drift", () => {
    expect(run([rule({ tradeSizeUsd: 500 })], snap({ verdict: "drift", marketOpen: false })).fire).toEqual([]);
    expect(run([rule({ tradeSizeUsd: 500 })], snap({ verdict: "drift" })).fire).toEqual([]);
  });
});
