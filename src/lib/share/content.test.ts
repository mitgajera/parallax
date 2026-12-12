import { describe, expect, it } from "vitest";
import type { IssuerScore } from "@/lib/issuers/model";
import type { AssetSummary, AssetTokenView } from "@/lib/queries/asset";
import type { WeekendResult } from "@/lib/queries/weekend";
import { assetCard, issuersCard, nyStamp, weekendCard } from "./content";

const NOW = Date.parse("2026-12-10T15:00:00Z");
const asset: AssetSummary = { rwaId: "nvidia", name: "Nvidia", ticker: "NVDA", assetClass: "stock", referenceSymbol: "NVDA" };

function token(latest: Partial<NonNullable<AssetTokenView["latest"]>> | null, symbol = "NVDAx"): AssetTokenView {
  return {
    mint: symbol,
    coinId: symbol,
    symbol,
    issuerName: "xStocks",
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

describe("assetCard", () => {
  it("shows a tradable discount while the market is open", () => {
    const card = assetCard(asset, [token({})]);
    expect(card).toMatchObject({ title: "NVDA · Nvidia", value: "−1.24%", valueTone: "discount", valueLabel: "Discount, market open" });
    expect(card.rows).toEqual([
      { label: "NVDAx (xStocks)", value: "$133.40 per share" },
      { label: "Real NVDA", value: "$135.07" },
    ]);
    expect(card.stamp).toBe(nyStamp(NOW));
  });

  it("never calls drift tradable", () => {
    const card = assetCard(asset, [token({ verdict: "drift", driftReason: "market_closed", gapPct: 1.79 })]);
    expect(card).toMatchObject({ value: "+1.79%", valueTone: "drift", valueLabel: "Drift, not tradable" });
  });

  it("prefers a token with a gap and says when there is no data", () => {
    expect(assetCard(asset, [token({ gapPct: null, verdict: null }, "A"), token({}, "B")]).rows[0].label).toBe("B (xStocks)");
    expect(assetCard(asset, [token(null)])).toMatchObject({ value: "n/a", valueLabel: "No data yet", rows: [] });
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
    expect(card).toMatchObject({ value: "70%", valueLabel: "direction right, 53 of 76", subtitle: "Fri, Dec 4 close to Mon, Dec 7 open" });
    expect(card.rows.map((row) => row.value)).toEqual(["0.81 pts", "41% better", "76"]);
    expect(weekendCard(undefined, NOW)).toMatchObject({ value: "n/a", valueLabel: "Not scored yet" });
  });
});

describe("issuersCard", () => {
  it("lists the top ranked issuers and skips unranked ones", () => {
    const issuer = (name: string, score: number | null, gap: number | null) => ({ issuerName: name, score, medianAbsGapPct: gap }) as IssuerScore;
    const card = issuersCard([issuer("xStocks", 72, 0.127), issuer("Backpack", 57, 0.18), issuer("Ondo", null, null)], NOW);
    expect(card).toMatchObject({ value: "72", valueLabel: "xStocks leads" });
    expect(card.rows).toEqual([
      { label: "#1 xStocks", value: "72 · 0.13% gap", bar: 72 },
      { label: "#2 Backpack", value: "57 · 0.18% gap", bar: 57 },
    ]);
    expect(issuersCard([], NOW)).toMatchObject({ value: "n/a", rows: [] });
  });
});
