import { describe, expect, it } from "vitest";
import { candleTitle, EMPTY_CANDLES, freshTrades, nextCandleState, holderSpark, priceDomain, priceTicks, referenceAt, referenceRuns, timeTicks, tradeSizeLabel } from "./activity-logic";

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

describe("referenceRuns with a custom step", () => {
  it("joins points one step apart and breaks beyond it", () => {
    const M5 = 5 * 60_000;
    const runs = referenceRuns(
      [
        { t: 0, price: 1, open: true },
        { t: M5, price: 2, open: true },
        { t: 3 * M5, price: 3, open: true },
      ],
      M5,
    );
    expect(runs.map((r) => r.points.length)).toEqual([2, 1]);
  });
});

describe("timeTicks", () => {
  const range = (start: number, step: number, n: number) => Array.from({ length: n }, (_, i) => start + i * step);

  it("labels intraday candles with ET clock times on round hours", () => {
    const times = range(Date.parse("2026-12-11T14:00:00Z"), 5 * 60_000, 96);
    const ticks = timeTicks(times, 5 * 60_000, false, 8);
    expect(ticks[0]).toEqual({ t: Date.parse("2026-12-11T15:00:00Z"), label: "10:00" });
    expect(ticks.length).toBeLessThanOrEqual(8);
    expect(ticks.every((tick) => /^\d{2}:00$/.test(tick.label))).toBe(true);
  });

  it("names the weekday where an ET day starts", () => {
    const times = range(Date.parse("2026-12-10T05:00:00Z"), 3_600_000, 72);
    const ticks = timeTicks(times, 3_600_000, false, 6);
    expect(ticks.map((t) => t.label)).toEqual(["12:00", "Fri", "12:00", "Sat", "12:00"]);
    expect(ticks[1].t).toBe(Date.parse("2026-12-11T05:00:00Z"));
  });

  it("uses weekdays for day-spaced ticks on short intraday windows and dates on long ones", () => {
    const three = range(Date.parse("2026-12-09T05:00:00Z"), 3_600_000, 72);
    expect(timeTicks(three, 3_600_000, false, 3).map((t) => t.label)).toEqual(["Thu", "Fri"]);
    const month = range(Date.parse("2026-11-11T05:00:00Z"), 3_600_000, 720);
    expect(timeTicks(month, 3_600_000, false, 6).every((t) => /^[A-Z][a-z]{2} \d{1,2}$/.test(t.label))).toBe(true);
  });

  it("uses UTC calendar dates for daily candles", () => {
    const times = range(Date.parse("2026-09-14T00:00:00Z"), 86_400_000, 90);
    const ticks = timeTicks(times, 86_400_000, true, 7);
    expect(ticks.length).toBeGreaterThan(1);
    expect(ticks.length).toBeLessThanOrEqual(8);
    expect(ticks.every((tick) => /^[A-Z][a-z]{2} \d{1,2}$/.test(tick.label))).toBe(true);
  });

  it("returns nothing without enough candles", () => {
    expect(timeTicks([1], 60_000, false, 5)).toEqual([]);
  });
});

describe("candleTitle", () => {
  it("formats ET for intraday and the UTC date for daily candles", () => {
    expect(candleTitle(Date.parse("2026-12-11T19:35:00Z"), false)).toBe("Fri Dec 11 14:35 ET");
    expect(candleTitle(Date.parse("2026-12-11T00:00:00Z"), true)).toBe("Dec 11, 2026 UTC");
  });
});

describe("freshTrades", () => {
  const trade = (id: string, mint = "M") => ({ id, mint, t: 0, side: "buy" as const, sizeUsd: 1, price: 1, unit: "share" as const, symbol: "S", issuerName: "I", dex: null, txHash: id });
  const tape = (...ids: string[]) => ({ status: "ok" as const, at: 0, tokens: [], trades: ids.map((id) => trade(id)) });

  it("flags only trades that were not in the previous poll", () => {
    expect([...freshTrades(tape("a", "b"), tape("c", "a", "b"))]).toEqual(["M:c"]);
  });
  it("flags nothing on the first load or when a section is not ok", () => {
    expect(freshTrades(null, tape("a")).size).toBe(0);
    expect(freshTrades({ status: "unavailable" }, tape("a")).size).toBe(0);
    expect(freshTrades(tape("a"), { status: "unavailable" }).size).toBe(0);
  });
});

describe("nextCandleState", () => {
  const ok = (interval: "1h" | "5m") => ({ status: "ok" as const, interval, token: { mint: "m", symbol: "S", issuerName: "I" }, unit: "share" as const, candles: [], perShareFrom: null, reference: [], referenceLabel: null });

  it("stores a loaded section and clears failure and staleness", () => {
    const failed = { ...EMPTY_CANDLES, failed: { interval: "1h" as const, at: 1 }, stale: true };
    expect(nextCandleState(failed, "1h", ok("1h"), 2)).toEqual({ interval: "1h", section: ok("1h"), failed: null, stale: false });
  });

  it("keeps the last good candles on a failed refresh and marks them stale", () => {
    const loaded = nextCandleState(EMPTY_CANDLES, "1h", ok("1h"), 1);
    expect(nextCandleState(loaded, "1h", null, 2)).toMatchObject({ section: ok("1h"), stale: true, failed: null });
    expect(nextCandleState(loaded, "1h", { status: "unavailable" }, 2)).toMatchObject({ section: ok("1h"), stale: true });
  });

  it("records a failure for a newly picked interval with its time and keeps the old view", () => {
    const loaded = nextCandleState(EMPTY_CANDLES, "1h", ok("1h"), 1);
    expect(nextCandleState(loaded, "5m", null, 9)).toMatchObject({ interval: "1h", section: ok("1h"), failed: { interval: "5m", at: 9 }, stale: false });
    expect(nextCandleState(loaded, "5m", { status: "unavailable" }, 9)).toMatchObject({ interval: "5m", section: { status: "unavailable" } });
  });
});
