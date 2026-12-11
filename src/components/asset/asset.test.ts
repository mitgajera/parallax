import { describe, expect, it } from "vitest";
import type { AssetTokenView, GapPoint } from "@/lib/queries/asset";
import { briefVerdict, chooseHeadlineToken, formatMultiplier, isPreIpo, lineupHighlights, referenceSourceLabel } from "./asset-logic";
import { axisTicks, bucketize, bucketSessions, chartWindow, formatEtTick, hasEnoughHistory, historySummary, HOUR_MS, openBands, pivotHistory, rangeOptions, seriesStyle, sessionName, sessionShadingRanges } from "./history-logic";

type Latest = NonNullable<AssetTokenView["latest"]>;

function token(mint: string, latest: Partial<Latest> | null): AssetTokenView {
  return {
    mint,
    coinId: `${mint}-coin`,
    symbol: `${mint}x`,
    issuerName: `Issuer ${mint}`,
    latest:
      latest === null
        ? null
        : {
            observedAt: 0,
            tokenPriceUsd: 100,
            liquidityUsd: 1_000,
            multiplier: null,
            referencePrice: 100,
            referenceObservedAt: 0,
            referenceSource: "finnhub",
            session: "open",
            gapPct: 0,
            verdict: "premium",
            driftReason: null,
            ...latest,
          },
  };
}

describe("chooseHeadlineToken", () => {
  it("picks the most liquid token that has a reference", () => {
    const tokens = [
      token("a", { liquidityUsd: 9_000_000, gapPct: null, referencePrice: null, verdict: null }),
      token("b", { liquidityUsd: 50_000 }),
      token("c", { liquidityUsd: 200_000 }),
      token("d", null),
    ];
    expect(chooseHeadlineToken(tokens)?.mint).toBe("c");
  });

  it("treats unknown liquidity as shallowest", () => {
    expect(chooseHeadlineToken([token("a", { liquidityUsd: null }), token("b", { liquidityUsd: 1 })])?.mint).toBe("b");
  });

  it("falls back to any token with data, then to null", () => {
    const noRef = [token("a", { gapPct: null, referencePrice: null, liquidityUsd: 5 }), token("b", null)];
    expect(chooseHeadlineToken(noRef)?.mint).toBe("a");
    expect(chooseHeadlineToken([token("x", null)])).toBeNull();
    expect(chooseHeadlineToken([])).toBeNull();
  });
});

describe("lineupHighlights", () => {
  it("marks the cheapest and the deepest tokenization", () => {
    const tokens = [
      token("a", { tokenPriceUsd: 101, liquidityUsd: 5_000_000 }),
      token("b", { tokenPriceUsd: 99.5, liquidityUsd: 40_000 }),
      token("c", { tokenPriceUsd: 100, liquidityUsd: null }),
    ];
    expect(lineupHighlights(tokens)).toEqual({ cheapestMint: "b", deepestMint: "a" });
  });

  it("highlights nothing with fewer than two comparable tokens", () => {
    expect(lineupHighlights([token("a", {}), token("b", null)])).toEqual({ cheapestMint: null, deepestMint: null });
    expect(lineupHighlights([token("a", { liquidityUsd: 10 }), token("b", { liquidityUsd: null })]).deepestMint).toBeNull();
  });

  it("ignores stale or implausible tokens and refuses ties", () => {
    const tokens = [
      token("stale", { tokenPriceUsd: 1, liquidityUsd: 9e9, verdict: "drift", driftReason: "stale_token" }),
      token("odd", { tokenPriceUsd: 2, verdict: "drift", driftReason: "implausible_gap" }),
      token("a", { tokenPriceUsd: 100, liquidityUsd: 10 }),
      token("b", { tokenPriceUsd: 100, liquidityUsd: 20 }),
    ];
    expect(lineupHighlights(tokens)).toEqual({ cheapestMint: null, deepestMint: "b" });
  });

  it("keeps market-closed drift tokens comparable", () => {
    const tokens = [
      token("a", { tokenPriceUsd: 98, verdict: "drift", driftReason: "market_closed" }),
      token("b", { tokenPriceUsd: 99, verdict: "drift", driftReason: "market_closed" }),
    ];
    expect(lineupHighlights(tokens).cheapestMint).toBe("a");
  });
});

describe("formatting helpers", () => {
  it("formats multipliers and reference sources", () => {
    expect(formatMultiplier(1.002834)).toBe("1.0028");
    expect(referenceSourceLabel("finnhub")).toBe("Finnhub");
    expect(referenceSourceLabel(null)).toBe("unknown source");
  });

  it("cycles distinguishable series styles", () => {
    expect(seriesStyle(0)).not.toEqual(seriesStyle(1));
    expect(seriesStyle(6)).toEqual(seriesStyle(0));
  });
});

const T0 = Date.UTC(2026, 11, 3, 14, 30);
const MIN = 60_000;

function point(minute: number, session: string, mint = "a", gapPct = 0.5): GapPoint {
  return { t: T0 + minute * MIN, mint, gapPct, session };
}

describe("sessionShadingRanges", () => {
  it("returns no ranges for an all-open window", () => {
    expect(sessionShadingRanges([point(0, "open"), point(1, "open")])).toEqual([]);
  });

  it("shades contiguous non-open stretches up to the next open point", () => {
    const points = [point(0, "open"), point(5, "post"), point(10, "closed"), point(15, "pre"), point(20, "open"), point(25, "open")];
    expect(sessionShadingRanges(points)).toEqual([{ from: T0 + 5 * MIN, to: T0 + 20 * MIN }]);
  });

  it("handles unsorted input, multiple mints and a trailing closed stretch", () => {
    const points = [point(10, "closed", "b"), point(0, "open", "a"), point(5, "closed", "a"), point(12, "closed", "a")];
    expect(sessionShadingRanges(points)).toEqual([{ from: T0 + 5 * MIN, to: T0 + 12 * MIN }]);
  });

  it("splits ranges across recorder outages instead of shading unseen time", () => {
    const points = [point(0, "closed"), point(5, "closed"), point(120, "closed"), point(125, "open")];
    expect(sessionShadingRanges(points)).toEqual([
      { from: T0, to: T0 + 5 * MIN },
      { from: T0 + 120 * MIN, to: T0 + 125 * MIN },
    ]);
  });

  it("handles empty input", () => {
    expect(sessionShadingRanges([])).toEqual([]);
  });
});

describe("pivotHistory", () => {
  it("pivots points into one row per minute with a column per mint", () => {
    const points = [point(0, "open", "a", 0.1), { ...point(0, "open", "b", -0.2), t: T0 + 20_000 }, point(1, "open", "a", 0.3), point(1, "open", "zzz", 9)];
    expect(pivotHistory(points, ["a", "b"])).toEqual([
      { t: T0, a: 0.1, b: -0.2 },
      { t: T0 + MIN, a: 0.3, b: null },
    ]);
  });
});

describe("history helpers", () => {
  it("needs at least two distinct minutes of history", () => {
    expect(hasEnoughHistory([])).toBe(false);
    expect(hasEnoughHistory([point(0, "open", "a"), point(0, "open", "b")])).toBe(false);
    expect(hasEnoughHistory([point(0, "open"), point(1, "open")])).toBe(true);
  });

  it("places axis ticks on ET midnight and noon", () => {
    const from = Date.UTC(2026, 11, 1, 15, 20);
    const ticks = axisTicks(from, from + 72 * HOUR_MS);
    expect(ticks.map(formatEtTick)).toEqual(["Tue 12:00", "Wed 00:00", "Wed 12:00", "Thu 00:00", "Thu 12:00", "Fri 00:00"]);
  });

  it("summarises each issuer for screen readers", () => {
    const points = [point(0, "open", "a", -0.4), point(1, "closed", "a", 0.3), point(2, "closed", "a", 0.12)];
    const summary = historySummary(points, [{ mint: "a", issuerName: "xStocks" }, { mint: "b", issuerName: "Ondo" }], 1);
    expect(summary).toBe("Gap over the last 72 hours. xStocks: latest +0.12%, range −0.40% to +0.30%. 1 closed or extended-hours period is shaded as drift.");
    expect(historySummary([], [], 0)).toBe("No gap history recorded yet.");
  });
});

describe("chartWindow", () => {
  const now = Date.parse("2026-12-04T08:00:00Z");
  const point = (minutesAgo: number): GapPoint => ({ t: now - minutesAgo * 60_000, mint: "m", gapPct: -1, session: "closed" });

  it("fits a short history instead of squashing it into the last pixels of 72 hours", () => {
    const window = chartWindow([point(90), point(1)], now);
    expect(window.to).toBe(now);
    expect(window.from).toBeCloseTo(now - 90 * 60_000 * 1.05, 0);
    expect(window.stepHours).toBe(1);
  });

  it("never extends beyond the 72 hour query window", () => {
    const window = chartWindow([point(80 * 60)], now);
    expect(window.from).toBe(now - 72 * HOUR_MS);
    expect(window.stepHours).toBe(12);
  });

  it("uses a minimum 30 minute span and widens tick steps with the span", () => {
    expect(now - chartWindow([point(2)], now).from).toBeCloseTo(30 * 60_000 * 1.05, 0);
    expect(chartWindow([point(20 * 60)], now).stepHours).toBe(3);
    expect(chartWindow([point(40 * 60)], now).stepHours).toBe(6);
  });
});

describe("chart buckets and bands", () => {
  it("averages each 15 minute bucket and centres it, capped at now", () => {
    const points = [point(0, "open", "a", 1), point(5, "open", "a", 2), point(16, "open", "a", 4)];
    const k = Math.floor(T0 / (15 * MIN)) * 15 * MIN;
    expect(bucketize(points, T0 + 20 * MIN)).toEqual([
      { k, t: k + 7.5 * MIN, g: 1.5 },
      { k: k + 15 * MIN, t: T0 + 20 * MIN, g: 4 },
    ]);
  });

  it("marks open sessions as bands and splits them across outages", () => {
    const points = [point(0, "open"), point(10, "open"), point(15, "closed"), point(60, "open"), point(200, "open")];
    expect(openBands(points)).toEqual([
      { from: T0, to: T0 + 15 * MIN },
      { from: T0 + 60 * MIN, to: T0 + 60 * MIN },
      { from: T0 + 200 * MIN, to: T0 + 200 * MIN },
    ]);
  });

  it("labels each bucket with the session of the point nearest its middle", () => {
    const k = Math.floor(T0 / (15 * MIN)) * 15 * MIN;
    const sessions = bucketSessions([{ ...point(0, "pre"), t: k + MIN }, { ...point(0, "open"), t: k + 8 * MIN }]);
    expect(sessions[k]).toBe("open");
    expect(sessionName("open", "Market open")).toBe("Market open");
    expect(sessionName("post")).toBe("After hours");
    expect(sessionName(undefined)).toBe("Closed");
  });

  it("offers a range only when it has enough points and coverage", () => {
    const now = T0 + 72 * HOUR_MS;
    const dense = Array.from({ length: 72 * 4 }, (_, i) => ({ t: now - i * 15 * MIN, mint: "a", gapPct: 0, session: "open" }));
    expect(rangeOptions(dense, now).map((r) => r.label)).toEqual(["6H", "24H", "3D"]);
    const recent = dense.filter((p) => p.t > now - 4 * HOUR_MS);
    expect(rangeOptions(recent, now).map((r) => r.label)).toEqual(["6H"]);
    expect(rangeOptions([], now)).toEqual([]);
  });
});

describe("briefVerdict", () => {
  it("keeps the domain verdict and shortens the copy", () => {
    expect(briefVerdict(null)).toMatchObject({ tradable: false, detail: "Not recorded yet" });
    expect(briefVerdict({ gapPct: null, verdict: null, driftReason: null })).toMatchObject({ tradable: false, label: "No reference", detail: "No real price" });
    expect(briefVerdict({ gapPct: -1.2, verdict: "drift", driftReason: "pre_market" })).toMatchObject({ tradable: false, label: "Drift", detail: "Pre-market estimate" });
    expect(briefVerdict({ gapPct: 0.5, verdict: "premium", driftReason: null })).toMatchObject({ tradable: true, label: "Premium", detail: "Token above real" });
    expect(briefVerdict({ gapPct: -0.5, verdict: "premium", driftReason: null })).toMatchObject({ tradable: true, label: "Discount", detail: "Token below real" });
    expect(isPreIpo("openai-pre-ipo")).toBe(true);
    expect(isPreIpo("nvidia")).toBe(false);
  });
});
