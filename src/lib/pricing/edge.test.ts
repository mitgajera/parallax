import { describe, expect, it } from "vitest";
import type { LadderPoint } from "@/lib/domain/types";
import { effectivePriceAt, maxSizeForEdge, switchEdgePct, tokenVsRealEdge } from "./edge";

const ladder = (points: Array<[number, number]>): LadderPoint[] =>
  points.map(([sizeUsd, effectivePricePerShareUsd]) => ({ sizeUsd, effectivePricePerShareUsd }));

describe("effectivePriceAt", () => {
  const buy = ladder([
    [1000, 98.5],
    [100, 98],
    [10_000, 101],
  ]);

  it("returns exact points regardless of input order", () => {
    expect(effectivePriceAt(buy, 100)).toBe(98);
    expect(effectivePriceAt(buy, 1000)).toBe(98.5);
    expect(effectivePriceAt(buy, 10_000)).toBe(101);
  });

  it("interpolates linearly between neighbouring points", () => {
    expect(effectivePriceAt(buy, 550)).toBeCloseTo(98.25, 12);
    expect(effectivePriceAt(buy, 5500)).toBeCloseTo(99.75, 12);
  });

  it("returns null outside the ladder range instead of extrapolating", () => {
    expect(effectivePriceAt(buy, 99.99)).toBeNull();
    expect(effectivePriceAt(buy, 10_000.01)).toBeNull();
    expect(effectivePriceAt([], 100)).toBeNull();
  });

  it("handles a single point ladder", () => {
    const single = ladder([[500, 50]]);
    expect(effectivePriceAt(single, 500)).toBe(50);
    expect(effectivePriceAt(single, 501)).toBeNull();
  });

  it("does not mutate the input", () => {
    const copy = buy.map((p) => ({ ...p }));
    effectivePriceAt(buy, 550);
    expect(buy).toEqual(copy);
  });

  it("rejects invalid sizes and ladder points", () => {
    expect(() => effectivePriceAt(buy, 0)).toThrow(RangeError);
    expect(() => effectivePriceAt(buy, Number.NaN)).toThrow(RangeError);
    expect(() => effectivePriceAt(ladder([[100, 0]]), 100)).toThrow(RangeError);
    expect(() => effectivePriceAt(ladder([[-1, 10]]), 100)).toThrow(RangeError);
  });
});

describe("tokenVsRealEdge", () => {
  it("buys the token at a discount and nets out both slippages", () => {
    const edge = tokenVsRealEdge({
      referencePrice: 100,
      buyLadder: ladder([
        [100, 98],
        [1000, 98.5],
      ]),
      sellLadder: ladder([
        [100, 97.5],
        [1000, 97],
      ]),
      sizeUsd: 1000,
    });
    if (!edge) throw new Error("expected an edge");
    expect(edge.side).toBe("buy_token");
    // mid 97.75; gross 100/97.75-1; entry 98.5/97.75-1; exit 1-97/97.75; net (100*97/97.75)/98.5-1
    expect(edge.grossPct).toBeCloseTo(2.3017902813, 9);
    expect(edge.entryCostPct).toBeCloseTo(0.7672634271, 9);
    expect(edge.exitCostPct).toBeCloseTo(0.7672634271, 9);
    expect(edge.netPct).toBeCloseTo(0.7438949979, 9);
  });

  it("charges the spread on both legs even at the smallest size", () => {
    const edge = tokenVsRealEdge({
      referencePrice: 100,
      buyLadder: ladder([[1000, 99]]),
      sellLadder: ladder([[1000, 98]]),
      sizeUsd: 1000,
    });
    if (!edge) throw new Error("expected an edge");
    // mid 98.5; exit at convergence 100*98/98.5 = 99.4924
    expect(edge.grossPct).toBeCloseTo(1.5228426396, 9);
    expect(edge.entryCostPct).toBeCloseTo(0.5076142132, 9);
    expect(edge.exitCostPct).toBeCloseTo(0.5076142132, 9);
    expect(edge.netPct).toBeCloseTo(0.4973593806, 9);
  });

  it("reports a loss when the discount is smaller than the round-trip spread", () => {
    const edge = tokenVsRealEdge({
      referencePrice: 100,
      buyLadder: ladder([[1000, 99.9]]),
      sellLadder: ladder([[1000, 98.9]]),
      sizeUsd: 1000,
    });
    expect(edge?.side).toBe("buy_token");
    expect(edge?.netPct).toBeCloseTo(-0.4034215302, 9);
  });

  it("returns null for crossed quotes where selling pays more than buying", () => {
    expect(
      tokenVsRealEdge({
        referencePrice: 100,
        buyLadder: ladder([[1000, 99]]),
        sellLadder: ladder([[1000, 101]]),
        sizeUsd: 1000,
      }),
    ).toBeNull();
  });

  it("sells the token at a premium and rebuys at convergence", () => {
    const edge = tokenVsRealEdge({
      referencePrice: 100,
      buyLadder: ladder([
        [100, 102.5],
        [1000, 103],
      ]),
      sellLadder: ladder([
        [100, 102],
        [1000, 101.5],
      ]),
      sizeUsd: 1000,
    });
    if (!edge) throw new Error("expected an edge");
    expect(edge.side).toBe("sell_token");
    // mid 102.25; gross 102.25/100-1; entry 1-101.5/102.25; exit 103/102.25-1; net 101.5/(100*103/102.25)-1
    expect(edge.grossPct).toBeCloseTo(2.25, 12);
    expect(edge.entryCostPct).toBeCloseTo(0.7334963325, 9);
    expect(edge.exitCostPct).toBeCloseTo(0.7334963325, 9);
    expect(edge.netPct).toBeCloseTo(0.7609223301, 9);
  });

  it("sells a small premium that barely covers the round trip", () => {
    const edge = tokenVsRealEdge({
      referencePrice: 100,
      buyLadder: ladder([[1000, 101.5]]),
      sellLadder: ladder([[1000, 100.5]]),
      sizeUsd: 1000,
    });
    expect(edge?.side).toBe("sell_token");
    expect(edge?.netPct).toBeCloseTo(0.0049261, 6);
  });

  it("reports a negative net when slippage exceeds the discount", () => {
    const edge = tokenVsRealEdge({
      referencePrice: 100,
      buyLadder: ladder([
        [100, 99.5],
        [5000, 101],
      ]),
      sellLadder: ladder([
        [100, 99],
        [5000, 97],
      ]),
      sizeUsd: 5000,
    });
    if (!edge) throw new Error("expected an edge");
    expect(edge.side).toBe("buy_token");
    expect(edge.grossPct).toBeGreaterThan(0);
    // mid 99.25; (100*97/99.25)/101-1
    expect(edge.netPct).toBeCloseTo((9700 / 99.25 / 101 - 1) * 100, 12);
    expect(edge.netPct).toBeLessThan(0);
  });

  it("uses interpolated prices for sizes between ladder points", () => {
    const edge = tokenVsRealEdge({
      referencePrice: 100,
      buyLadder: ladder([
        [100, 98],
        [1000, 99],
      ]),
      sellLadder: ladder([
        [100, 97],
        [1000, 96],
      ]),
      sizeUsd: 550,
    });
    expect(edge?.netPct).toBeCloseTo(((100 * 96.5) / 97.5 / 98.5 - 1) * 100, 12);
  });

  it("returns null when there is no discount or premium", () => {
    expect(
      tokenVsRealEdge({
        referencePrice: 100,
        buyLadder: ladder([[100, 100.2]]),
        sellLadder: ladder([[100, 99.8]]),
        sizeUsd: 100,
      }),
    ).toBeNull();
    expect(
      tokenVsRealEdge({
        referencePrice: 100,
        buyLadder: ladder([[100, 100]]),
        sellLadder: ladder([[100, 100]]),
        sizeUsd: 100,
      }),
    ).toBeNull();
  });

  it("returns null when the size is outside either ladder or a ladder is empty", () => {
    const buyLadder = ladder([
      [100, 98],
      [1000, 98.5],
    ]);
    const sellLadder = ladder([
      [100, 97.5],
      [500, 97],
    ]);
    expect(tokenVsRealEdge({ referencePrice: 100, buyLadder, sellLadder, sizeUsd: 800 })).toBeNull();
    expect(tokenVsRealEdge({ referencePrice: 100, buyLadder, sellLadder, sizeUsd: 50 })).toBeNull();
    expect(tokenVsRealEdge({ referencePrice: 100, buyLadder: [], sellLadder, sizeUsd: 100 })).toBeNull();
  });

  it("rejects an invalid reference price", () => {
    expect(() =>
      tokenVsRealEdge({ referencePrice: 0, buyLadder: ladder([[100, 1]]), sellLadder: ladder([[100, 1]]), sizeUsd: 100 }),
    ).toThrow(RangeError);
  });
});

describe("maxSizeForEdge", () => {
  it("returns the largest size before the first point below the threshold, even if later points recover", () => {
    const points = [
      { sizeUsd: 5000, netPct: 0.9 },
      { sizeUsd: 100, netPct: 1.5 },
      { sizeUsd: 2000, netPct: 0.4 },
      { sizeUsd: 1000, netPct: 1.1 },
    ];
    expect(maxSizeForEdge(points, 0.5)).toBe(1000);
  });

  it("returns the largest size when all points pass, counting equality as a pass", () => {
    expect(
      maxSizeForEdge(
        [
          { sizeUsd: 100, netPct: 1 },
          { sizeUsd: 1000, netPct: 0.5 },
        ],
        0.5,
      ),
    ).toBe(1000);
  });

  it("returns null when the smallest size already fails or the list is empty", () => {
    expect(
      maxSizeForEdge(
        [
          { sizeUsd: 100, netPct: 0.2 },
          { sizeUsd: 1000, netPct: 2 },
        ],
        0.5,
      ),
    ).toBeNull();
    expect(maxSizeForEdge([], 0.5)).toBeNull();
  });

  it("rejects non-finite values", () => {
    expect(() => maxSizeForEdge([{ sizeUsd: 100, netPct: Number.NaN }], 0)).toThrow(RangeError);
    expect(() => maxSizeForEdge([{ sizeUsd: 100, netPct: 1 }], Number.NaN)).toThrow(RangeError);
  });
});

describe("switchEdgePct", () => {
  it("measures shares gained or lost when switching tokenizations", () => {
    expect(switchEdgePct(10, 10.25)).toBeCloseTo(2.5, 12);
    expect(switchEdgePct(10, 9.9)).toBeCloseTo(-1, 12);
    expect(switchEdgePct(3, 3)).toBe(0);
  });

  it("rejects invalid share counts", () => {
    expect(() => switchEdgePct(0, 1)).toThrow(RangeError);
    expect(() => switchEdgePct(1, Number.NaN)).toThrow(RangeError);
    expect(() => switchEdgePct(1, -1)).toThrow(RangeError);
  });
});
