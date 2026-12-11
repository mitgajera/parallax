import { describe, expect, it } from "vitest";
import { holderSpark, priceDomain, priceTicks, referenceAt, referenceRuns, tradeSizeLabel } from "./activity-logic";

const H = 3_600_000;

describe("priceDomain", () => {
  it("spans candles and reference with padding", () => {
    const [lo, hi] = priceDomain([{ t: 0, o: 10, h: 12, l: 9, c: 11, v: 1 }], [{ t: 0, price: 13, open: true }])!;
    expect(lo).toBeCloseTo(9 - 0.32, 6);
    expect(hi).toBeCloseTo(13 + 0.32, 6);
  });
  it("pads a flat series and returns null when empty", () => {
    const [lo, hi] = priceDomain([{ t: 0, o: 100, h: 100, l: 100, c: 100, v: 0 }], [])!;
    expect(hi - lo).toBeCloseTo(1, 6);
    expect(priceDomain([], [])).toBeNull();
  });
});

describe("priceTicks", () => {
  it("returns round steps inside the range", () => {
    expect(priceTicks(121.3, 128.9)).toEqual([122, 124, 126, 128]);
    expect(priceTicks(5, 5)).toEqual([]);
  });
});

describe("referenceRuns", () => {
  it("splits by session and at gaps, joining session changes", () => {
    const runs = referenceRuns([
      { t: 0, price: 1, open: false },
      { t: H, price: 2, open: true },
      { t: 2 * H, price: 3, open: true },
      { t: 5 * H, price: 4, open: true },
    ]);
    expect(runs.map((r) => [r.open, r.points.map((p) => p.price)])).toEqual([
      [false, [1]],
      [true, [1, 2, 3]],
      [true, [4]],
    ]);
    expect(referenceRuns([])).toEqual([]);
  });
  it("finds the reference for a candle hour", () => {
    const points = [{ t: H, price: 2, open: true }];
    expect(referenceAt(points, H)).toEqual(points[0]);
    expect(referenceAt(points, 0)).toBeNull();
  });
});

describe("holderSpark", () => {
  it("draws a path across the box and needs two points", () => {
    expect(holderSpark([{ t: 0, count: 10 }], 100, 20)).toBe("");
    expect(holderSpark([{ t: 0, count: 10 }, { t: 1, count: 20 }], 100, 20)).toBe("M0.0,20.0L100.0,0.0");
    expect(holderSpark([{ t: 0, count: 5 }, { t: 1, count: 5 }], 100, 20)).toBe("M0.0,10.0L100.0,10.0");
  });
});

describe("tradeSizeLabel", () => {
  it("shows cents for small trades and compact for large ones", () => {
    expect(tradeSizeLabel(48.0667)).toBe("$48.07");
    expect(tradeSizeLabel(25_400)).toBe("$25.4K");
  });
});
