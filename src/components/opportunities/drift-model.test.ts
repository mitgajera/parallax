import { describe, expect, it } from "vitest";
import type { AssetGroup } from "@/components/board/board-model";
import type { Company } from "@/components/board/markets-model";
import type { BoardRow } from "@/lib/queries/board";
import { alertHref, bySide, gapSide, sideCounts, sparkMints, widestDrift } from "./drift-model";

const token = (mint: string, gapPct: number | null): BoardRow =>
  ({ mint, rwaId: `id-${mint}`, gapPct }) as BoardRow;

const company = (id: string, gap: number | null, liquidityUsd = 100_000, bestGap: number | null = gap): Company => {
  const best = token(`${id}-best`, bestGap);
  const lead = token(`${id}-lead`, 0.1);
  return {
    group: { best, lead } as AssetGroup,
    rwaId: id,
    name: `Name ${id}`,
    ticker: id.toUpperCase(),
    assetClass: "stock",
    image: null,
    liquidityUsd,
    real: 100,
    tok: gap === null ? null : 100 * (1 + gap / 100),
    gap,
    tradable: false,
    noGapLabel: "Closed",
    issuers: ["xStocks"],
  };
};

describe("widestDrift", () => {
  it("ranks liquid companies by absolute gap, widest first", () => {
    const out = widestDrift([company("a", 0.5), company("b", -3), company("c", 2)]);
    expect(out.map((e) => e.rwaId)).toEqual(["b", "c", "a"]);
  });

  it("drops thin companies and companies without a gap", () => {
    const out = widestDrift([company("thin", 9, 24_999), company("nogap", null), company("ok", 1, 25_000)]);
    expect(out.map((e) => e.rwaId)).toEqual(["ok"]);
  });

  it("drops non-finite gaps", () => {
    expect(widestDrift([company("nan", Number.NaN), company("inf", Number.POSITIVE_INFINITY)])).toEqual([]);
  });

  it("breaks ties on liquidity and respects the limit", () => {
    const out = widestDrift([company("a", 1, 30_000), company("b", -1, 90_000), company("c", 0.2)], 2);
    expect(out.map((e) => e.rwaId)).toEqual(["b", "a"]);
  });

  it("uses the best token for alerts and falls back to the lead for history", () => {
    const [entry] = widestDrift([company("x", 1.5, 100_000, null)]);
    expect(entry.mint).toBe("x-best");
    expect(entry.sparkMint).toBe("x-lead");
    const [withGap] = widestDrift([company("y", 1.5)]);
    expect(withGap.sparkMint).toBe("y-best");
  });

  it("carries prices through without inventing them", () => {
    const [entry] = widestDrift([{ ...company("z", 1), real: null, tok: null }]);
    expect(entry.real).toBeNull();
    expect(entry.tok).toBeNull();
  });
});

describe("direction", () => {
  it("maps token above real to sell and below to buy, matching the pill arrow", () => {
    expect(gapSide(1.2)).toBe("sell_token");
    expect(gapSide(-1.2)).toBe("buy_token");
    expect(gapSide(-0.001)).toBe("sell_token");
    expect(gapSide(-0.01)).toBe("buy_token");
  });

  it("filters and counts by side", () => {
    const gaps = [1, -2, 3, -0.5, 0.2];
    expect(bySide(gaps, "all", gapSide)).toEqual(gaps);
    expect(bySide(gaps, "buy_token", gapSide)).toEqual([-2, -0.5]);
    expect(bySide(gaps, "sell_token", gapSide)).toEqual([1, 3, 0.2]);
    expect(sideCounts(gaps, gapSide)).toEqual({ all: 5, buy_token: 2, sell_token: 3 });
    expect(sideCounts([], gapSide)).toEqual({ all: 0, buy_token: 0, sell_token: 0 });
  });
});

describe("alertHref", () => {
  it("prefills the company token and the matching alert direction", () => {
    expect(alertHref({ mint: "Abc123", gap: 2 })).toBe("/alerts?mint=Abc123&side=premium");
    expect(alertHref({ mint: "Abc123", gap: -2 })).toBe("/alerts?mint=Abc123&side=discount");
  });

  it("encodes the mint", () => {
    expect(alertHref({ mint: "a&b", gap: 1 })).toBe("/alerts?mint=a%26b&side=premium");
  });
});

describe("sparkMints", () => {
  it("covers the top rows of every direction view without duplicates", () => {
    const entries = widestDrift([company("a", 5), company("b", 4), company("c", -3), company("d", -0.5)], Infinity);
    expect(sparkMints(entries, 1).sort()).toEqual(["a-best", "c-best"]);
    expect(sparkMints(entries, 2).sort()).toEqual(["a-best", "b-best", "c-best", "d-best"]);
    expect(sparkMints([])).toEqual([]);
  });
});
