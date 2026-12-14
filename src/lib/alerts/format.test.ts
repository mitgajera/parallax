import { describe, expect, it } from "vitest";
import {
  action,
  alertMessage,
  clip,
  digestMessage,
  esc,
  followAlertMessage,
  gapsMessage,
  grid,
  isButtonUrl,
  marketLine,
  PRE_WIDTH,
  priceMessage,
  signedPct,
  walletTradeMessage,
  weekendScoredMessage,
  type CompanyEntry,
} from "./format";
import type { CompanyToken } from "./personal";

const NOW = Date.parse("2026-12-09T16:00:00Z");
const SITE = "https://parallax.test";
const MONDAY_OPEN = Date.parse("2026-12-14T14:30:00Z");
const OPEN = { session: "open" as const, nextOpenAt: Date.parse("2026-12-10T14:30:00Z") };
const CLOSED = { session: "closed" as const, nextOpenAt: MONDAY_OPEN };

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

function meta(overrides: Partial<CompanyToken> = {}): CompanyToken {
  return tok({ rwaId: "meta", ticker: "META", name: "Meta Platforms", tokenSymbol: "METAx", gapPct: 0.25, liquidityUsd: 770_000, tokenPriceUsd: 689.02, referencePrice: 687.34, ...overrides });
}

const urls = (token: CompanyToken) => ({ trade: `${SITE}/trade/${token.mint}?side=buy`, chart: `${SITE}/asset/${token.rwaId}` });
const fire = (token: CompanyToken) => ({ follow: { chatId: 1, rwaId: token.rwaId, armed: true, lastFiredAt: null }, token });

function preRows(text: string): string[] {
  return [...text.matchAll(/<pre>([\s\S]*?)<\/pre>/g)].flatMap((match) => match[1].split("\n"));
}

function expectMobileWidth(text: string) {
  for (const row of preRows(text)) expect([...row.replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">")].length).toBeLessThanOrEqual(PRE_WIDTH);
}

describe("escaping", () => {
  it("escapes every HTML special character Telegram parses", () => {
    expect(esc(`<b>"Tom & Jerry"</b>`)).toBe("&lt;b&gt;&quot;Tom &amp; Jerry&quot;&lt;/b&gt;");
    expect(esc("&amp;")).toBe("&amp;amp;");
    expect(esc(12.5)).toBe("12.5");
  });

  it("keeps injected markup from names out of every message", () => {
    const evil = tok({ name: '<a href="https://evil.test">x</a>', issuerName: "<i>", tokenSymbol: "</pre><b>", ticker: "<NV>" });
    const messages = [
      followAlertMessage([fire(evil)], urls),
      followAlertMessage([fire(evil), fire(evil)], urls),
      digestMessage(NOW, [{ ticker: "<NV>", token: evil }], SITE),
      gapsMessage([{ ticker: "<NV>", token: evil }], OPEN, NOW, SITE),
      priceMessage({ ticker: "<NV>", name: "<x>", assetClass: "stock" }, [evil, tok({ issuerName: "</pre>", ticker: "<NV>" })], OPEN, NOW, urls, []),
      alertMessage(
        {
          rule: { id: 1, mint: evil.mint, direction: "discount", thresholdPct: 1, minSizeUsd: 0, tradeSizeUsd: null, armed: true, lastFiredAt: null },
          snapshot: { ...evil, gapPct: -1.24 },
          fillableUsd: null,
        },
        { rwaId: "x", name: evil.name, assetClass: "stock", tokenSymbol: evil.tokenSymbol, issuerName: evil.issuerName, ticker: evil.ticker },
        urls(evil),
      ),
      walletTradeMessage({
        wallet: "9WzDXwBbmkg8ZTbNMqUxvQRAyrZzDsGYdLVL9zYtAWWM",
        at: NOW,
        lines: [{ verb: "Bought", amount: 1, shares: 1, tokenSymbol: evil.tokenSymbol, ticker: evil.ticker, name: evil.name, issuerName: "</pre>", rwaId: "x" }],
        txUrl: "https://solscan.io/tx/x",
        assetUrl: () => SITE,
      }),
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

describe("layout helpers", () => {
  it("clips long text with an ellipsis and keeps short text", () => {
    expect(clip("Backpack Exchange", 8)).toBe("Backpac…");
    expect(clip("xStocks", 8)).toBe("xStocks");
    expect([...clip("ÄÖÜ".repeat(5), 4)]).toHaveLength(4);
  });

  it("aligns columns, right-aligns numbers and lets a short row span", () => {
    expect(
      grid(
        [
          ["", "Token", "Gap"],
          ["A", "$1.00", "▲ +1.00%"],
          ["Long", "$1,000.00", "▼ -10.00%"],
          ["None", "no fresh price"],
        ],
        ["left", "right", "right"],
      ),
    ).toEqual(["          Token        Gap", "A         $1.00   ▲ +1.00%", "Long  $1,000.00  ▼ -10.00%", "None  no fresh price"]);
  });

  it("describes the market state once, with the next open when closed", () => {
    expect(marketLine("stock", OPEN, NOW)).toBe("NYSE open · tradable gaps");
    expect(marketLine("stock", CLOSED, NOW)).toBe("NYSE closed · opens Mon 9:30 AM ET · gaps are drift");
    expect(marketLine("stock", { session: "pre", nextOpenAt: Date.parse("2026-12-09T14:30:00Z") }, Date.parse("2026-12-09T13:00:00Z"))).toBe(
      "NYSE pre-market · opens 9:30 AM ET · gaps are drift",
    );
    expect(marketLine("stock", { session: "post" }, NOW)).toBe("NYSE after hours · gaps are drift");
    expect(marketLine("stock", null, NOW)).toBe("Market session unknown · gaps are drift");
  });
});

describe("/price", () => {
  const company = { ticker: "META", name: "Meta Platforms", assetClass: "stock" as const };

  it("renders a closed market as drift with the next open and flags a stale quote", () => {
    const tokens = [
      meta({ verdict: "drift", driftReason: "market_closed", marketOpen: false }),
      meta({ issuerName: "Backpack", tokenSymbol: "METAbp", tokenPriceUsd: 690.44, gapPct: 0.45, liquidityUsd: 572_000, verdict: "drift", driftReason: "stale_token", marketOpen: false }),
    ];
    const { text, keyboard } = priceMessage(company, tokens, CLOSED, NOW, urls, [action("Follow META", "fl:META")]);
    expect(text).toBe(
      [
        "<b>META</b> · Meta Platforms",
        "NYSE closed · opens Mon 9:30 AM ET · gaps are drift",
        "<pre>             Token       Gap    Liq",
        "xStocks    $689.02  ▲ +0.25%  $770K",
        "Backpack*  $690.44  ▲ +0.45%  $572K",
        "Real       $687.34</pre>",
        "* Backpack: drift, token price stale",
        "<i>11:00 AM ET · Token data by Coingecko · Not financial advice</i>",
      ].join("\n"),
    );
    expect(keyboard).toEqual([[{ text: "View chart", url: `${SITE}/asset/meta` }], [{ text: "Follow META", callback_data: "fl:META" }]]);
    expectMobileWidth(text);
  });

  it("renders an open market with the cheapest issuer call-out and clips a long issuer name", () => {
    const tokens = [meta(), meta({ issuerName: "Backpack Exchange", tokenPriceUsd: 690.44, gapPct: 0.45, liquidityUsd: 572_000 })];
    const { text, keyboard } = priceMessage(company, tokens, OPEN, NOW, urls, []);
    expect(text).toBe(
      [
        "<b>META</b> · Meta Platforms",
        "NYSE open · tradable gaps",
        "<pre>            Token       Gap    Liq",
        "xStocks   $689.02  ▲ +0.25%  $770K",
        "Backpac…  $690.44  ▲ +0.45%  $572K",
        "Real      $687.34</pre>",
        "Cheapest: <b>xStocks</b>, 0.21% below Backpack Exchange",
        "<i>11:00 AM ET · Token data by Coingecko · Not financial advice</i>",
      ].join("\n"),
    );
    expect(keyboard?.[0].map((button) => button.text)).toEqual(["Trade on Parallax", "View chart"]);
    expectMobileWidth(text);
  });

  it("marks a drift row while the market is open and never offers a trade for it", () => {
    const { text, keyboard } = priceMessage(company, [meta({ verdict: "drift", driftReason: "stale_reference" })], OPEN, NOW, urls, []);
    expect(text).toContain("xStocks*  $689.02  ▲ +0.25%  $770K");
    expect(text).toContain("* xStocks: drift, real price stale");
    expect(text).not.toContain("Cheapest");
    expect(keyboard).toEqual([[{ text: "View chart", url: `${SITE}/asset/meta` }]]);
  });

  it("shows a single issuer without a call-out and says when the real price is missing", () => {
    const { text } = priceMessage(
      { ticker: "NVDA", name: "Nvidia", assetClass: "stock" },
      [tok({ verdict: "drift", driftReason: "post_market", marketOpen: false, referencePrice: null, liquidityUsd: null })],
      { session: "post", nextOpenAt: Date.parse("2026-12-10T14:30:00Z") },
      NOW,
      urls,
      [],
    );
    expect(text).toBe(
      [
        "<b>NVDA</b> · Nvidia",
        "NYSE after hours · opens Thu 9:30 AM ET · gaps are drift",
        "<pre>           Token       Gap  Liq",
        "xStocks  $133.40  ▼ -1.24%  n/a",
        "Real     missing</pre>",
        "<i>11:00 AM ET · Token data by Coingecko · Not financial advice</i>",
      ].join("\n"),
    );
  });

  it("escapes a name with & and <", () => {
    const { text } = priceMessage({ ticker: "AT&T", name: "AT&T <Inc>", assetClass: "stock" }, [tok({ issuerName: "R&D <x>" })], OPEN, NOW, urls, []);
    expect(text).toContain("<b>AT&amp;T</b> · AT&amp;T &lt;Inc&gt;");
    expect(text).toContain("R&amp;D &lt;x&gt;  $133.40");
    expect(text).not.toContain("<x>");
  });

  it("says there is no fresh price instead of showing a stale number", () => {
    const { text, keyboard } = priceMessage({ ticker: "NVDA", name: "Nvidia", assetClass: "stock" }, [], OPEN, NOW, urls, []);
    expect(text).toContain("No fresh price for NVDA in the last 10 minutes.");
    expect(text).not.toContain("$");
    expect(keyboard).toBeUndefined();
  });

  it("offers a trade button only for a tradable gap", () => {
    const labels = (keyboard: { text: string }[][] | undefined) => (keyboard ?? []).flat().map((button) => button.text);
    expect(labels(priceMessage(company, [meta()], OPEN, NOW, urls, []).keyboard)).toContain("Trade on Parallax");
    const closed = priceMessage(company, [meta({ verdict: "drift", marketOpen: false, driftReason: "market_closed" })], CLOSED, NOW, urls, []);
    expect(labels(closed.keyboard)).not.toContain("Trade on Parallax");
    expect(labels(closed.keyboard)).toContain("View chart");
  });
});

describe("/gaps", () => {
  it("sorts by absolute gap, labels tradable vs drift and puts missing prices last", () => {
    const { text, keyboard } = gapsMessage(
      [
        { ticker: "DRFT", token: tok({ gapPct: 5, verdict: "drift", driftReason: "stale_reference" }) },
        { ticker: "NONE", token: null },
        { ticker: "NVDA", token: tok() },
      ],
      OPEN,
      NOW,
      SITE,
    );
    expect(text).toBe(
      [
        "<b>Your companies now</b>",
        "NYSE open · tradable gaps",
        "<pre>        Token       Gap",
        "DRFT  $133.40  ▲ +5.00%  drift",
        "NVDA  $133.40  ▼ -1.24%  tradable",
        "NONE  no fresh price</pre>",
        "Tradable means the real market is open and both prices are fresh. Drift is not a tradable gap.",
        "<i>11:00 AM ET · Token data by Coingecko</i>",
      ].join("\n"),
    );
    expect(keyboard).toEqual([[{ text: "Open Parallax", url: SITE }], [{ text: "Refresh", callback_data: "gaps" }]]);
  });

  it("never calls a gap tradable when the market is closed", () => {
    const { text } = gapsMessage([{ ticker: "NVDA", token: tok({ marketOpen: false, verdict: "drift", driftReason: "market_closed" }) }], CLOSED, NOW, SITE);
    expect(text).toContain("NYSE closed · opens Mon 9:30 AM ET · gaps are drift");
    expect(text).toContain("NVDA  $133.40  ▼ -1.24%  drift");
    expect(text).not.toContain("  tradable");
  });

  it("caps many companies at 10 rows, clips long tickers and links the rest", () => {
    const entries: CompanyEntry[] = Array.from({ length: 13 }, (_, i) => ({ ticker: i === 0 ? "VERYLONGTICKER" : `T${i}`, token: tok({ gapPct: 13 - i, tokenPriceUsd: 1234.5 }) }));
    const { text } = gapsMessage(entries, OPEN, NOW, SITE);
    const rows = preRows(text);
    expect(rows).toHaveLength(11);
    expect(rows[1]).toBe("VERYL…  $1,234.50  ▲ +13.00%  tradable");
    expect(text).toContain(`</pre>\n<a href="${SITE}/">and 3 more</a>\n`);
    expect(text).not.toContain("T12");
    expectMobileWidth(text);
  });
});

describe("gap alerts", () => {
  it("shows the headline, token vs real per share, the state, issuer, liquidity and time", () => {
    const { text, keyboard } = alertMessage(
      {
        rule: { id: 7, mint: "M", direction: "discount", thresholdPct: 1, minSizeUsd: 0, tradeSizeUsd: null, armed: true, lastFiredAt: null },
        snapshot: { mint: "M", gapPct: -1.24, verdict: "premium", marketOpen: true, tokenPriceUsd: 133.4, referencePrice: 135.07, liquidityUsd: 1_000_000, observedAt: NOW },
        fillableUsd: 5000,
      },
      { rwaId: "nvidia", name: "Nvidia", assetClass: "stock", tokenSymbol: "NVDAx", issuerName: "xStocks", ticker: "NVDA" },
      { trade: `${SITE}/trade/M`, chart: `${SITE}/asset/nvidia` },
    );
    expect(text).toBe(
      [
        "<b>NVDA ▼ -1.24%</b> · Nvidia",
        "<pre>Token  $133.40  per share",
        "Real   $135.07  per share</pre>",
        "NYSE open · tradable gap",
        "NVDAx by xStocks · liq $1M · 11:00 AM ET",
        "Positive after costs up to about <code>$5,000</code>",
        "",
        "<i>Alert #7 · Token data by Coingecko · Not financial advice. /stop 7 turns it off.</i>",
      ].join("\n"),
    );
    expect(keyboard?.[1]).toEqual([
      { text: "Turn this alert off", callback_data: "off:7" },
      { text: "Mute 1 hour", callback_data: "mute" },
    ]);
  });

  it("sends one followed company as a card with unfollow and mute buttons", () => {
    const { text, keyboard } = followAlertMessage([fire(tok({ gapPct: 0.4, referencePrice: null }))], urls);
    expect(text).toContain("<b>Tradable gap</b> on a company you follow\n\n<b>NVDA ▲ +0.40%</b> · Nvidia\n<pre>Token  $133.40  per share\nReal   missing</pre>");
    expect(keyboard?.[1]).toEqual([
      { text: "Unfollow NVDA", callback_data: "uf:NVDA" },
      { text: "Mute 1 hour", callback_data: "mute" },
    ]);
  });

  it("groups several companies in one table with a trade button each and one mute button", () => {
    const fires = [tok(), tok({ ticker: "TSLA", name: "Tesla", rwaId: "tesla", tokenSymbol: "TSLAx", gapPct: 2.5, referencePrice: null, liquidityUsd: null, tokenPriceUsd: 1234.5 })].map(fire);
    const message = followAlertMessage(fires, urls);
    expect(message.text).toBe(
      [
        "<b>2 companies you follow have tradable gaps</b>",
        "NYSE open · tradable gaps · 10:59 AM ET",
        "<pre>          Token     Real       Gap",
        "NVDA    $133.40  $135.07  ▼ -1.24%",
        "TSLA  $1,234.50  missing  ▲ +2.50%</pre>",
        "",
        "<i>Token data by Coingecko · Not financial advice. /threshold changes the trigger.</i>",
      ].join("\n"),
    );
    expect(message.keyboard).toEqual([
      [
        { text: "Trade NVDA", url: `${SITE}/trade/${fires[0].token.mint}?side=buy` },
        { text: "Trade TSLA", url: `${SITE}/trade/${fires[1].token.mint}?side=buy` },
      ],
      [{ text: "Mute 1 hour", callback_data: "mute" }],
    ]);
    expectMobileWidth(message.text);
  });
});

describe("wallet trade alerts", () => {
  it("keeps the verb, amount and share estimate in the shared card style", () => {
    const { text, keyboard } = walletTradeMessage({
      wallet: "9WzDXwBbmkg8ZTbNMqUxvQRAyrZzDsGYdLVL9zYtAWWM",
      at: NOW,
      lines: [
        { verb: "Sold", amount: 2, shares: 3, tokenSymbol: "NVDAx", ticker: "NVDA", name: "Nvidia & Co", issuerName: "xStocks", rwaId: "nvidia" },
        { verb: "Received", amount: 0.5, shares: null, tokenSymbol: "TSLAx", ticker: "TSLA", name: "Tesla", issuerName: "xStocks", rwaId: "tesla" },
      ],
      txUrl: "https://solscan.io/tx/x",
      assetUrl: (id) => `${SITE}/asset/${id}`,
    });
    expect(text).toBe(
      [
        "<b>Sold 2 NVDAx</b> · Nvidia &amp; Co (NVDA)",
        "<pre>Issuer  xStocks",
        "Shares  ≈ 3</pre>",
        "<b>Received 0.5 TSLAx</b> · Tesla (TSLA)",
        "<pre>Issuer  xStocks</pre>",
        "Wallet <code>9WzD…AWWM</code> · 11:00 AM ET",
        "",
        "<i>Activity in your linked wallet · Not financial advice. /wallet off stops these.</i>",
      ].join("\n"),
    );
    expect(keyboard?.flat().map((button) => button.text)).toEqual(["View NVDA on Parallax", "View TSLA on Parallax", "Solscan"]);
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
