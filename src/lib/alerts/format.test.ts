import { describe, expect, it } from "vitest";
import {
  action,
  digestMessage,
  esc,
  followAlertMessage,
  gapsMessage,
  isButtonUrl,
  priceMessage,
  signedPct,
  weekendScoredMessage,
  type CompanyEntry,
} from "./format";
import type { CompanyToken } from "./personal";

const NOW = Date.parse("2026-12-09T16:00:00Z");
const SITE = "https://parallax.test";

function tok(overrides: Partial<CompanyToken> = {}): CompanyToken {
  return {
    mint: "Xsc9qvGR1efVDFGLrVsmkzv3qi45LTBjeUKSPmx9qEh",
    rwaId: "nvidia",
    ticker: "NVDA",
    name: "Nvidia",
    assetClass: "stock",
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

const urls = (token: CompanyToken) => ({ trade: `${SITE}/trade/${token.mint}?side=buy`, chart: `${SITE}/asset/${token.rwaId}` });

describe("escaping", () => {
  it("escapes every HTML special character Telegram parses", () => {
    expect(esc(`<b>"Tom & Jerry"</b>`)).toBe("&lt;b&gt;&quot;Tom &amp; Jerry&quot;&lt;/b&gt;");
    expect(esc("&amp;")).toBe("&amp;amp;");
    expect(esc(12.5)).toBe("12.5");
  });

  it("keeps injected markup from names out of every message", () => {
    const evil = tok({ name: '<a href="https://evil.test">x</a>', issuerName: "<i>", tokenSymbol: "</pre><b>", ticker: "<NV>" });
    const messages = [
      followAlertMessage([{ follow: { chatId: 1, rwaId: "nvidia", armed: true, lastFiredAt: null }, token: evil }], urls),
      followAlertMessage(
        [evil, evil].map((token) => ({ follow: { chatId: 1, rwaId: "nvidia", armed: true, lastFiredAt: null }, token })),
        urls,
      ),
      digestMessage(NOW, [{ ticker: "<NV>", token: evil }], SITE),
      gapsMessage([{ ticker: "<NV>", token: evil }], "open", NOW, SITE),
      priceMessage({ ticker: "<NV>", name: "<x>", assetClass: "stock" }, [evil], "open", NOW, urls, []),
    ];
    for (const { text } of messages) {
      expect(text).not.toContain("<a href=\"https://evil");
      expect(text).not.toContain("<NV>");
      expect(text).not.toContain("</pre><b>");
      expect(text).toContain("&lt;NV&gt;");
      expect(text.match(/<pre>/g)?.length ?? 0).toBe(text.match(/<\/pre>/g)?.length ?? 0);
    }
    expect(messages[0].keyboard?.[1]).toEqual([{ text: "Mute 1 hour", callback_data: "mute" }]);
  });
});

describe("buttons", () => {
  it("keeps callback data within Telegram's 64 bytes", () => {
    expect(action("ok", "x".repeat(64))).toEqual({ text: "ok", callback_data: "x".repeat(64) });
    expect(() => action("too long", "é".repeat(33))).toThrow(RangeError);
  });

  it("only uses public https URLs as buttons", () => {
    expect(isButtonUrl("https://parallax.test/trade/x")).toBe(true);
    expect(isButtonUrl("http://parallax.test")).toBe(false);
    expect(isButtonUrl("https://localhost:3000")).toBe(false);
    expect(isButtonUrl("javascript:alert(1)")).toBe(false);
  });
});

describe("numbers", () => {
  it("signs gaps with an arrow and never shows a signed zero", () => {
    expect(signedPct(-1.244)).toBe("▼ -1.24%");
    expect(signedPct(0.4)).toBe("▲ +0.40%");
    expect(signedPct(-0.001)).toBe("0.00%");
  });
});

describe("follow alerts", () => {
  it("groups several companies with a trade button each and one mute button", () => {
    const fires = [tok(), tok({ ticker: "TSLA", name: "Tesla", rwaId: "tesla", tokenSymbol: "TSLAx", gapPct: 2.5, referencePrice: null, liquidityUsd: null })].map((token) => ({
      follow: { chatId: 1, rwaId: token.rwaId, armed: true, lastFiredAt: null },
      token,
    }));
    const message = followAlertMessage(fires, urls);
    expect(message.text).toContain("<b>2 companies you follow have tradable gaps</b>\nNYSE open · 10:59 AM ET");
    expect(message.text).toContain("<b>TSLA</b> ▲ +2.50% · TSLAx (xStocks)\nToken <code>$133.40</code> vs real missing · liq unknown");
    expect(message.keyboard).toEqual([
      [
        { text: "Trade NVDA", url: `${SITE}/trade/${fires[0].token.mint}?side=buy` },
        { text: "Trade TSLA", url: `${SITE}/trade/${fires[1].token.mint}?side=buy` },
      ],
      [{ text: "Mute 1 hour", callback_data: "mute" }],
    ]);
  });
});

describe("digest and weekend", () => {
  it("shows the biggest gaps first, missing data last, and the rest as +N more", () => {
    const entries: CompanyEntry[] = [
      { ticker: "MISS", token: null },
      ...Array.from({ length: 9 }, (_, i) => ({ ticker: `T${i}`, token: tok({ gapPct: i / 10 + 0.1, verdict: "drift" as const, marketOpen: false }) })),
    ];
    const { text } = digestMessage(NOW, entries, SITE);
    const table = /<pre>([\s\S]*)<\/pre>/.exec(text)![1].split("\n");
    expect(table).toHaveLength(8);
    expect(table[0]).toBe("T8  ▲ +0.90%  NVDAx");
    expect(text).not.toContain("MISS");
    expect(text).toContain("</pre>\n+2 more\n");
    expect(text).toContain("Drift only, not tradable until the open.");
  });

  it("scores the weekend with implied vs actual moves", () => {
    const { text, keyboard } = weekendScoredMessage(
      { scored: 10, directionHits: 7, medianAbsErrorPct: 0.31 },
      [{ ticker: "NVDA", tokenSymbol: "NVDAx", impliedMovePct: 0.84, actualMovePct: -0.2 }, { ticker: "OPEN", tokenSymbol: "OPENx", impliedMovePct: 1 }],
      `${SITE}/weekend`,
    );
    expect(text).toContain("Direction right on 7 of 10 liquid tokens.\nMedian miss 0.31%.");
    expect(text).toContain("<pre>NVDA  NVDAx  ▲ +0.84%  vs  ▼ -0.20%</pre>");
    expect(text).not.toContain("OPEN");
    expect(keyboard).toEqual([[{ text: "Full results", url: `${SITE}/weekend` }]]);
  });
});

describe("gaps now", () => {
  it("labels tradable and drift separately and lists tradable first", () => {
    const { text } = gapsMessage(
      [
        { ticker: "DRFT", token: tok({ gapPct: 5, verdict: "drift", driftReason: "stale_reference" }) },
        { ticker: "NONE", token: null },
        { ticker: "NVDA", token: tok() },
      ],
      "open",
      NOW,
      SITE,
    );
    expect(text).toContain("<b>Your companies now</b> · NYSE open · 11:00 AM ET");
    expect(text).toContain("<pre>NVDA  ▼ -1.24%  tradable  NVDAx\nDRFT  ▲ +5.00%  drift     NVDAx\nNONE  no fresh price</pre>");
  });

  it("never calls a gap tradable when the market is closed", () => {
    const { text } = gapsMessage([{ ticker: "NVDA", token: tok({ marketOpen: false }) }], "closed", NOW, SITE);
    expect(text).toContain("NYSE closed");
    expect(text).toContain("drift");
    expect(text).not.toContain("tradable  ");
  });
});

describe("price", () => {
  it("shows each verified token with its drift reason when not tradable", () => {
    const { text, keyboard } = priceMessage(
      { ticker: "NVDA", name: "Nvidia", assetClass: "stock" },
      [tok({ verdict: "drift", driftReason: "post_market", marketOpen: false })],
      "post",
      NOW,
      urls,
      [action("Follow NVDA", "fl:NVDA")],
    );
    expect(text).toContain("<b>NVDA</b> · Nvidia\nNYSE after hours · 11:00 AM ET");
    expect(text).toContain("<b>NVDAx</b> (xStocks) ▼ -1.24% drift, after hours");
    expect(text).toContain("Token data by CoinGecko");
    expect(keyboard?.[1]).toEqual([{ text: "Follow NVDA", callback_data: "fl:NVDA" }]);
  });

  it("says there is no fresh price instead of showing a stale number", () => {
    const { text, keyboard } = priceMessage({ ticker: "NVDA", name: "Nvidia", assetClass: "stock" }, [], "open", NOW, urls, []);
    expect(text).toContain("No fresh price for NVDA in the last 10 minutes.");
    expect(text).not.toContain("$");
    expect(keyboard).toBeUndefined();
  });
});

describe("/price buttons", () => {
  const priceUrls = () => ({ trade: `${SITE}/trade/x`, chart: `${SITE}/asset/nvidia` });
  const labels = (keyboard: { text: string }[][] | undefined) => (keyboard ?? []).flat().map((button) => button.text);

  it("offers a trade button only for a tradable gap", () => {
    const open = priceMessage({ ticker: "NVDA", name: "Nvidia", assetClass: "stock" }, [tok()], "open", NOW, priceUrls, []);
    expect(labels(open.keyboard)).toContain("Trade on Parallax");

    const drift = tok({ verdict: "drift", marketOpen: false, driftReason: "market_closed" });
    const closed = priceMessage({ ticker: "NVDA", name: "Nvidia", assetClass: "stock" }, [drift], "closed", NOW, priceUrls, []);
    expect(labels(closed.keyboard)).not.toContain("Trade on Parallax");
    expect(labels(closed.keyboard)).toContain("View chart");
  });
});
