import { describe, expect, it } from "vitest";
import {
  ALERT_COOLDOWN_MS,
  ALERT_OPPORTUNITY_MAX_AGE_MS,
  ALERT_SNAPSHOT_MAX_AGE_MS,
  describeRule,
  evaluateAlerts,
  type AlertOpportunity,
  type AlertRule,
  type AlertSnapshot,
} from "./model";
import { alertMessage } from "./format";

const NOW = Date.parse("2026-12-09T16:00:00Z");
const MINT = "Xsc9qvGR1efVDFGLrVsmkzv3qi45LTBjeUKSPmx9qEh";

function rule(overrides: Partial<AlertRule> = {}): AlertRule {
  return { id: 7, mint: MINT, direction: "discount", thresholdPct: 1, minSizeUsd: 0, tradeSizeUsd: null, armed: true, lastFiredAt: null, ...overrides };
}

function snap(overrides: Partial<AlertSnapshot> = {}): AlertSnapshot {
  return { mint: MINT, gapPct: -1.24, verdict: "premium", marketOpen: true, tokenPriceUsd: 133.4, referencePrice: 135.07, liquidityUsd: 1_000_000, observedAt: NOW - 60_000, ...overrides };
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

  const card = { ...subject, rwaId: "nvidia", name: "Nvidia", assetClass: "stock" as const };
  const urls = { trade: "https://parallax-v1.vercel.app/trade/X?side=buy", chart: "https://parallax-v1.vercel.app/asset/nvidia" };

  it("writes the Telegram card with prices, liquidity, session, time, attribution and how to stop", () => {
    const [fired] = run([rule()], snap(), opp()).fire;
    const message = alertMessage(fired, card, urls);
    expect(message.text).toBe(
      [
        "<b>NVDA</b> ▼ -1.24% · Nvidia",
        "<b>NVDAx</b> (xStocks) trades 1.24% below real NVDA",
        "",
        "Token <code>$133.40</code> per share",
        "Real <code>$135.07</code> per share",
        "Liquidity <code>$1M</code>",
        "NYSE open, tradable gap · 10:59 AM ET",
        "Positive after costs up to about <code>$5,000</code>",
        "",
        "<i>Alert #7 · Token data by CoinGecko · Not financial advice. /stop 7 turns it off.</i>",
      ].join("\n"),
    );
    expect(message.keyboard).toEqual([
      [
        { text: "Trade on Parallax", url: urls.trade },
        { text: "View chart", url: urls.chart },
      ],
      [
        { text: "Turn this alert off", callback_data: "off:7" },
        { text: "Mute 1 hour", callback_data: "mute" },
      ],
    ]);
  });

  it("turns a sized rule into a buy-below or sell-above order the wallet still has to sign", () => {
    expect(describeRule(rule({ tradeSizeUsd: 500 }), subject)).toBe("Buy $500 of NVDAx (xStocks) at least 1% below real NVDA, while the market is open");
    expect(describeRule(rule({ direction: "premium", tradeSizeUsd: 250 }), subject)).toMatch(/^Sell \$250 of NVDAx/);

    const [fired] = run([rule({ tradeSizeUsd: 500 })], snap()).fire;
    const message = alertMessage(fired, card, { ...urls, trade: "https://p.test/trade/X?side=buy&size=500" });
    expect(message.text).toContain("Your buy order: <code>$500</code> of NVDAx.");
    expect(message.text).toContain("Review and sign in your wallet. Nothing is bought automatically.");
    expect(message.keyboard?.[0][0]).toEqual({ text: "Review buy order", url: "https://p.test/trade/X?side=buy&size=500" });

    const [sell] = run([rule({ direction: "premium", tradeSizeUsd: 250 })], snap({ gapPct: 1.5 })).fire;
    expect(alertMessage(sell, card, urls).text).toContain("Nothing is sold automatically.");
  });

  it("falls back to text links when the site is not public https, and never emits a URL button for it", () => {
    const [fired] = run([rule()], snap()).fire;
    const message = alertMessage(fired, card, { trade: "http://localhost:3000/trade/X?side=buy&a=1", chart: "http://localhost:3000/asset/nvidia" });
    expect(message.text).toContain('<a href="http://localhost:3000/trade/X?side=buy&amp;a=1">Trade on Parallax</a>');
    expect(message.keyboard).toEqual([[{ text: "Turn this alert off", callback_data: "off:7" }, { text: "Mute 1 hour", callback_data: "mute" }]]);
  });

  it("escapes issuer and company names from data", () => {
    const [fired] = run([rule()], snap()).fire;
    const text = alertMessage(fired, { ...card, name: "<script>&", issuerName: 'Evil" <b>' }, urls).text;
    expect(text).toContain("· &lt;script&gt;&amp;");
    expect(text).toContain("(Evil&quot; &lt;b&gt;)");
    expect(text).not.toContain("<script>");
  });

  it("says when the liquidity is unknown instead of inventing it", () => {
    const [fired] = run([rule()], snap({ liquidityUsd: null })).fire;
    expect(alertMessage(fired, card, urls).text).toContain("Liquidity unknown");
  });

  it("never fires a sized order on drift", () => {
    expect(run([rule({ tradeSizeUsd: 500 })], snap({ verdict: "drift", marketOpen: false })).fire).toEqual([]);
    expect(run([rule({ tradeSizeUsd: 500 })], snap({ verdict: "drift" })).fire).toEqual([]);
  });
});
