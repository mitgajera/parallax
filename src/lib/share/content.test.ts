import { describe, expect, it } from "vitest";
import type { IssuerScore } from "@/lib/issuers/model";
import type { LandingRow } from "@/lib/landing/model";
import type { AssetSummary, AssetTokenView, GapPoint } from "@/lib/queries/asset";
import type { WeekendResult } from "@/lib/queries/weekend";
import type { Opportunity } from "@/lib/trade/types";
import {
  assetCard,
  brandCard,
  driftState,
  FEATURES,
  featureCard,
  gapSpark,
  gapValue,
  issuersCard,
  marketsCard,
  nyStamp,
  opportunitiesCard,
  rowGap,
  signedPct,
  tradeCard,
  weekendCard,
} from "./content";

const NOW = Date.parse("2026-12-10T15:00:00Z");
const asset: AssetSummary = { rwaId: "nvidia", name: "Nvidia", ticker: "NVDA", assetClass: "stock", referenceSymbol: "NVDA" };

function token(latest: Partial<NonNullable<AssetTokenView["latest"]>> | null, symbol = "NVDAx", issuerName = "xStocks"): AssetTokenView {
  return {
    mint: symbol,
    coinId: symbol,
    symbol,
    issuerName,
    latest:
      latest === null
        ? null
        : {
            observedAt: NOW,
            tokenPriceUsd: 133.4,
            liquidityUsd: 1e6,
            multiplier: null,
            referencePrice: 135.07,
            referenceObservedAt: NOW,
            referenceSource: "finnhub",
            session: "open",
            gapPct: -1.236,
            verdict: "premium",
            driftReason: null,
            ...latest,
          },
  };
}

function landing(ticker: string, gapPct: number, tradable: boolean, liquidityUsd = 1e6): LandingRow {
  return { rwaId: ticker.toLowerCase(), ticker, name: ticker, assetClass: "stock", image: null, mint: ticker, realPrice: 100, tokenPrice: 100 * (1 + gapPct / 100), gapPct, tradable, liquidityUsd, issuers: 2 };
}

describe("gapValue", () => {
  it("colors a tradable gap by direction with a signed value", () => {
    expect(gapValue({ gapPct: 1.234, verdict: "premium", driftReason: null })).toEqual({ text: "+1.23%", tone: "up", arrow: "up", state: "Token above real, market open" });
    expect(gapValue({ gapPct: -0.5, verdict: "premium", driftReason: null })).toEqual({ text: "−0.50%", tone: "down", arrow: "down", state: "Token below real, market open" });
  });

  it("keeps drift grey and labels why", () => {
    expect(gapValue({ gapPct: 1.79, verdict: "drift", driftReason: "market_closed" })).toEqual({ text: "+1.79%", tone: "drift", arrow: "up", state: "Drift, market closed" });
    expect(gapValue({ gapPct: -2, verdict: "drift", driftReason: "post_market" })).toMatchObject({ tone: "drift", state: "Drift, after hours" });
    expect(driftState(null)).toBe("Drift, market closed");
    expect(driftState("stale_reference")).toBe("Stale reference price");
  });

  it("treats a gap that rounds to zero as neutral without an arrow", () => {
    expect(gapValue({ gapPct: 0.001, verdict: "premium", driftReason: null })).toEqual({ text: "0.00%", tone: "neutral", arrow: null, state: "In line, market open" });
    expect(signedPct(-0.004)).toBe("0.00%");
  });

  it("returns nothing when the gap or verdict is missing", () => {
    expect(gapValue({ gapPct: null, verdict: "premium", driftReason: null })).toBeNull();
    expect(gapValue({ gapPct: 1, verdict: null, driftReason: null })).toBeNull();
    expect(gapValue({ gapPct: Number.NaN, verdict: "premium", driftReason: null })).toBeNull();
  });

  it("never calls a non-tradable row tradable while the market is open", () => {
    expect(rowGap({ gapPct: 2, tradable: false }, true)).toMatchObject({ tone: "drift", state: "Drift, not tradable" });
    expect(rowGap({ gapPct: 2, tradable: false }, false)).toMatchObject({ tone: "drift", state: "Drift, market closed" });
    expect(rowGap({ gapPct: 2, tradable: true }, true)).toMatchObject({ tone: "up" });
  });
});

describe("assetCard", () => {
  it("shows real share, token per share and a tradable gap", () => {
    const headline = token({});
    const card = assetCard(asset, null, [headline, token({}, "NVDAon", "Ondo Finance")], headline, [], NOW);
    expect(card.company).toEqual({ logo: { ticker: "NVDA", image: null }, name: "Nvidia", tags: ["NVDA", "2 issuers"] });
    expect(card.value).toMatchObject({ text: "−1.24%", tone: "down", arrow: "down", label: "Token below real, market open" });
    expect(card.rows).toEqual([
      { label: "Real NVDA share", value: "$135.07" },
      { label: "Token per share", value: "$133.40", tone: "token", note: "NVDAx · xStocks" },
    ]);
    expect(card.stamp).toBe(nyStamp(NOW));
    expect(card.spark).toBeUndefined();
    expect(card.source).toContain("Data by CoinGecko");
  });

  it("labels drift grey when the market is closed", () => {
    const headline = token({ verdict: "drift", driftReason: "market_closed", gapPct: 1.79 });
    expect(assetCard(asset, null, [headline], headline, [], NOW).value).toMatchObject({ text: "+1.79%", tone: "drift", label: "Drift, market closed" });
  });

  it("says when there is no data instead of inventing numbers", () => {
    const empty = token(null);
    const card = assetCard(asset, null, [empty], empty, [], NOW);
    expect(card.value).toMatchObject({ text: "No data", tone: "neutral", arrow: null });
    expect(card.rows).toEqual([]);
    const noReference = token({ referencePrice: null, gapPct: null, verdict: null });
    const partial = assetCard(asset, null, [noReference], noReference, [], NOW);
    expect(partial.value).toMatchObject({ text: "n/a", label: "No real-world price to compare" });
    expect(partial.rows.map((row) => row.label)).toEqual(["Token per share"]);
  });

  it("builds a 24h spark only from the headline mint", () => {
    const history: GapPoint[] = Array.from({ length: 30 }, (_, index) => ({ t: NOW - (29 - index) * 40 * 60_000, mint: "NVDAx", gapPct: index % 2 ? 0.5 : -0.25, session: "open" }));
    history.push({ t: NOW, mint: "other", gapPct: 9, session: "open" });
    const spark = gapSpark(history, "NVDAx", NOW);
    expect(spark?.points.every((point) => point === 0.5 || point === -0.25)).toBe(true);
    expect(spark?.points.length).toBeLessThanOrEqual(49);
    expect(spark?.range).toBe("−0.25% to +0.50%");
    expect(gapSpark(history.slice(0, 3), "NVDAx", NOW)).toBeUndefined();
  });
});

describe("tradeCard", () => {
  const listing = { symbol: "NVDAx", issuerName: "xStocks", assetName: "Nvidia", ticker: "NVDA", image: null };

  it("shows the gap, state and a call to action", () => {
    const card = tradeCard(listing, token({ verdict: "drift", driftReason: "market_closed", gapPct: -0.8 }), NOW);
    expect(card).toMatchObject({ title: "Trade NVDAx", subtitle: "Nvidia · xStocks", cta: "Trade on Parallax" });
    expect(card.value).toMatchObject({ text: "−0.80%", tone: "drift", label: "Drift, market closed" });
  });

  it("falls back without numbers when the token is unavailable", () => {
    const card = tradeCard(listing, null, NOW);
    expect(card.value).toMatchObject({ text: "n/a", label: "Gap unavailable right now" });
    expect(card.rows).toEqual([]);
    expect(card.source).toBeUndefined();
  });
});

describe("brandCard", () => {
  it("falls back to a brand card with no numbers", () => {
    const card = brandCard(null, NOW);
    expect(card.strip).toBeUndefined();
    expect(card.rows).toEqual([]);
    expect(card.stamp).toBe("");
    expect(brandCard({ rows: [], marketOpen: true, companies: 0, recordedAt: null }, NOW).strip).toBeUndefined();
  });

  it("shows up to four live companies with token, real and gap", () => {
    const rows = ["A", "B", "C", "D", "E"].map((ticker, index) => landing(ticker, index - 2, true));
    const card = brandCard({ rows, marketOpen: true, companies: 40, recordedAt: NOW }, NOW);
    expect(card.strip?.items.map((item) => item.ticker)).toEqual(["A", "B", "C", "D"]);
    expect(card.strip?.items[0]).toMatchObject({ token: "$98.00", real: "$100.00", gap: { text: "−2.00%", tone: "down" } });
    expect(card.strip?.caption).toBe("US market open");
  });

  it("marks every gap as drift while the market is closed", () => {
    const card = brandCard({ rows: [landing("A", 1, false)], marketOpen: false, companies: 1, recordedAt: NOW }, NOW);
    expect(card.strip?.items[0].gap).toMatchObject({ tone: "drift", state: "Drift, market closed" });
    expect(card.strip?.caption).toBe("US market closed, gaps are drift");
  });
});

describe("marketsCard", () => {
  it("headlines the widest gap with counts", () => {
    const card = marketsCard({ rows: [landing("A", 0.4, true), landing("B", -3.1, true)], marketOpen: true, companies: 30, tokens: 90, issuers: 6 }, NOW);
    expect(card.value).toMatchObject({ text: "−3.10%", tone: "down", caption: "Widest gap now · B" });
    expect(card.rows.map((row) => row.value)).toEqual(["30", "90", "6"]);
    expect(marketsCard({ rows: [], marketOpen: true, companies: 0, tokens: 0, issuers: 0 }, NOW).value).toBeUndefined();
  });
});

describe("opportunitiesCard", () => {
  const opportunity = (bestNetPct: number | null, maxSizeUsd: number | null = null) => ({ tokenSymbol: "TSLAx", issuerName: "xStocks", bestNetPct, maxSizeUsd }) as Opportunity;

  it("shows the best net edge and counts while open", () => {
    const card = opportunitiesCard({ rows: [opportunity(0.42, 25_000), opportunity(-0.1), opportunity(null)], marketOpen: true }, NOW);
    expect(card.value).toMatchObject({ text: "+0.42%", tone: "up", caption: "Best net edge after costs" });
    expect(card.rows.map((row) => row.value)).toEqual(["3", "1", "$25K"]);
  });

  it("says nothing clears costs instead of inventing an edge", () => {
    expect(opportunitiesCard({ rows: [opportunity(-0.1)], marketOpen: true }, NOW).value).toMatchObject({ text: "0", tone: "neutral", label: "No gap clears costs right now" });
  });

  it("is never tradable while the market is closed", () => {
    expect(opportunitiesCard({ rows: [opportunity(0.42)], marketOpen: false }, NOW).value).toMatchObject({ text: "Closed", tone: "drift" });
  });
});

describe("weekendCard", () => {
  it("headlines direction accuracy with error and baseline", () => {
    const weekend = {
      closure: { closeAt: Date.parse("2026-12-04T21:00:00Z"), openAt: Date.parse("2026-12-07T14:30:00Z"), closeDate: "2026-12-04", openDate: "2026-12-07" },
      phase: "scored",
      rows: [],
      summary: { scored: 76, directionHits: 53, directionHitPct: 69.7, medianAbsErrorPct: 0.81, meanAbsErrorPct: 1, baselineMeanAbsErrorPct: 1.7, errorReductionPct: 41.2, alwaysUpHits: 40, alwaysUpHitPct: 52.6 },
      commit: null,
      closeRecorded: true,
    } as WeekendResult;
    const card = weekendCard(weekend, NOW);
    expect(card.value).toMatchObject({ text: "70%", label: "53 of 76 assets", caption: "Direction called right" });
    expect(card.subtitle).toBe("Fri, Dec 4 close to Mon, Dec 7 open");
    expect(card.rows.map((row) => row.value)).toEqual(["0.81 pts", "41% better", "76"]);
    expect(weekendCard(undefined, NOW).value).toMatchObject({ text: "n/a", label: "Not scored yet" });
  });
});

describe("issuersCard", () => {
  it("lists the top ranked issuers and skips unranked ones", () => {
    const issuer = (name: string, score: number | null, gap: number | null) => ({ issuerName: name, score, medianAbsGapPct: gap }) as IssuerScore;
    const card = issuersCard([issuer("xStocks", 72, 0.127), issuer("Backpack", 57, 0.18), issuer("Ondo", null, null)], NOW);
    expect(card.value).toMatchObject({ text: "72", label: "xStocks leads" });
    expect(card.rows).toEqual([
      { label: "#1 xStocks", value: "72", note: "0.13% median gap", bar: 72 },
      { label: "#2 Backpack", value: "57", note: "0.18% median gap", bar: 57 },
    ]);
    const empty = issuersCard([], NOW);
    expect(empty.value).toMatchObject({ text: "n/a" });
    expect(empty.rows).toEqual([]);
  });
});

describe("featureCard", () => {
  it("carries no market numbers and no wallet data", () => {
    for (const key of ["holdings", "profile"] as const) {
      const card = featureCard(FEATURES[key]);
      expect(card.value).toBeUndefined();
      expect(card.rows).toEqual([]);
      expect(card.stamp).toBe("");
      expect(JSON.stringify(card)).not.toMatch(/\d/);
    }
  });
});
