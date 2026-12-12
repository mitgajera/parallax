import { describe, expect, it } from "vitest";
import type { WeekendRow } from "@/lib/weekend/model";
import { excludedSummary, formatClosureRange, formatClosureWindow, formatPoints, scatterAxis, symmetricAxis } from "./weekend-format";

const closure = {
  closeAt: Date.parse("2026-12-04T21:00:00Z"),
  openAt: Date.parse("2026-12-07T14:30:00Z"),
  closeDate: "2026-12-04",
  openDate: "2026-12-07",
};

function excluded(reason: "no_weekend_trading" | "implausible_move" | "no_close" | "close_mismatch"): WeekendRow {
  return {
    status: "excluded",
    reason,
    rwaId: "x",
    ticker: "X",
    assetName: "X",
    tokenSymbol: "X",
    issuerName: "X",
    mint: "m",
    issuerCount: 1,
    liquidityUsd: null,
    liquid: false,
    tokenLatestAt: 0,
  };
}

describe("weekend formatting", () => {
  it("names the closure in New York time", () => {
    expect(formatClosureRange(closure)).toBe("Fri, Dec 4 close to Mon, Dec 7 open");
    expect(formatClosureWindow(closure)).toBe("Fri, Dec 4 16:00 ET to Mon, Dec 7 09:30 ET");
  });

  it("formats error points", () => {
    expect(formatPoints(0.8078)).toBe("0.81 pts");
    expect(formatPoints(null)).toBe("n/a");
  });

  it("summarizes excluded rows with counts and plurals in a fixed order", () => {
    expect(excludedSummary([])).toBeNull();
    expect(
      excludedSummary([excluded("close_mismatch"), excluded("no_weekend_trading"), excluded("no_weekend_trading"), excluded("implausible_move")]),
    ).toBe("Not scored: 2 tokens did not trade over the weekend, 1 implausible token move, 1 Friday close disagreed between sources.");
    expect(excludedSummary([excluded("no_close")], "No forecast yet")).toBe("No forecast yet: 1 missing Friday close.");
  });

  it("builds a symmetric axis with evenly spaced round ticks", () => {
    expect(symmetricAxis([0.2, -0.4])).toEqual({ domain: [-1, 1], ticks: [-1, -0.5, 0, 0.5, 1] });
    expect(symmetricAxis([1.3, -0.4]).domain).toEqual([-1.5, 1.5]);
    expect(symmetricAxis([-9.49, 3.96])).toEqual({ domain: [-10, 10], ticks: [-10, -7.5, -5, -2.5, 0, 2.5, 5, 7.5, 10] });
    expect(symmetricAxis([14])).toEqual({ domain: [-15, 15], ticks: [-15, -10, -5, 0, 5, 10, 15] });
  });

  it("fits the scatter axis to the bulk of the data so one outlier cannot flatten it", () => {
    const bulk = Array.from({ length: 40 }, (_, i) => (i % 2 ? 1 : -1) * (i / 10));
    expect(scatterAxis([...bulk, 10.4]).domain).toEqual([-5, 5]);
    expect(scatterAxis(bulk)).toEqual(symmetricAxis(bulk));
    expect(scatterAxis([0.2, -9])).toEqual(symmetricAxis([0.2, -9]));
  });
});
