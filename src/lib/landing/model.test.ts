import { describe, expect, it } from "vitest";
import type { BoardRow } from "@/lib/queries/board";
import { liquidRows, sparkChangePct, widestGaps } from "./model";

function row(overrides: Partial<BoardRow>): BoardRow {
  return {
    mint: `mint-${overrides.ticker ?? "X"}-${overrides.issuerName ?? "xStocks"}`,
    rwaId: `rwa-${overrides.ticker ?? "X"}`,
    assetName: "Example Corp",
    ticker: "X",
    assetClass: "stock",
    tokenSymbol: "Xx",
    issuerName: "xStocks",
    image: null,
    observedAt: 0,
    tokenPriceUsd: 100,
    liquidityUsd: 50_000,
    referenceSymbol: "X",
    referencePrice: 100,
    referenceObservedAt: 0,
    session: "closed",
    gapPct: -0.5,
    verdict: "drift",
    driftReason: null,
    ...overrides,
  };
}

describe("liquidRows", () => {
  it("groups tokens per company, sums liquidity and sorts by it", () => {
    const rows = liquidRows([
      row({ ticker: "AAA", issuerName: "xStocks", liquidityUsd: 20_000 }),
      row({ ticker: "AAA", issuerName: "Ondo Finance", liquidityUsd: 15_000 }),
      row({ ticker: "BBB", liquidityUsd: 90_000 }),
    ]);
    expect(rows.map((entry) => entry.ticker)).toEqual(["BBB", "AAA"]);
    expect(rows[1].liquidityUsd).toBe(35_000);
    expect(rows[1].issuers).toBe(2);
  });

  it("drops thin companies, missing references and implausible gaps", () => {
    const rows = liquidRows([
      row({ ticker: "THIN", liquidityUsd: 1_000 }),
      row({ ticker: "NOREF", referencePrice: null, gapPct: null }),
      row({ ticker: "WILD", gapPct: -80, driftReason: "implausible_gap" }),
      row({ ticker: "OK" }),
    ]);
    expect(rows.map((entry) => entry.ticker)).toEqual(["OK"]);
  });

  it("prices the token per underlying share from the gap and marks tradable premiums", () => {
    const [entry] = liquidRows([row({ ticker: "LIVE", session: "open", verdict: "premium", referencePrice: 50, tokenPriceUsd: 63, gapPct: 2 })]);
    expect(entry.realPrice).toBe(50);
    expect(entry.tokenPrice).toBeCloseTo(51);
    expect(entry.tradable).toBe(true);
  });
});

describe("widestGaps", () => {
  it("ranks by absolute gap and breaks ties by liquidity", () => {
    const rows = liquidRows([
      row({ ticker: "SMALL", gapPct: 0.2 }),
      row({ ticker: "DOWN", gapPct: -3 }),
      row({ ticker: "UP", gapPct: 3, liquidityUsd: 80_000 }),
      row({ ticker: "MID", gapPct: 1 }),
    ]);
    expect(widestGaps(rows, 3).map((entry) => entry.ticker)).toEqual(["UP", "DOWN", "MID"]);
  });

  it("puts tradable gaps ahead of wider drift gaps", () => {
    const rows = liquidRows([
      row({ ticker: "STALE", gapPct: -5, session: "open", verdict: "drift", driftReason: "stale_token" }),
      row({ ticker: "LIVE", gapPct: 1, session: "open", verdict: "premium" }),
    ]);
    expect(widestGaps(rows, 2).map((entry) => entry.ticker)).toEqual(["LIVE", "STALE"]);
  });
});

describe("sparkChangePct", () => {
  it("measures first to last price", () => {
    expect(sparkChangePct([{ t: 0, price: 100 }, { t: 1, price: 90 }, { t: 2, price: 110 }])).toBeCloseTo(10);
  });

  it("returns null without enough points or a zero base", () => {
    expect(sparkChangePct([{ t: 0, price: 100 }])).toBeNull();
    expect(sparkChangePct([{ t: 0, price: 0 }, { t: 1, price: 5 }])).toBeNull();
  });
});
