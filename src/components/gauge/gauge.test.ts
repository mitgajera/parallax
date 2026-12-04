import { describe, expect, it } from "vitest";
import { gapPosition } from "@/components/gap-bar";
import { DRIFT_TITLE, gapArrow, gaugeAriaLabel, gaugeHeading, gaugeMark, readoutSegments, sessionLabel } from "./gauge-model";
import { GAUGE_GEOMETRY, gapToX, ghostOffset, scaleLabel, scaleTicks } from "./gauge-scale";

describe("scale", () => {
  const { halfSpan, minTickSpacing } = GAUGE_GEOMETRY.lg;
  const ticks = scaleTicks(320, halfSpan, minTickSpacing);

  it("maps gaps through the shared board scale", () => {
    expect(gapToX(0, 320, halfSpan)).toBe(320);
    expect(gapToX(2, 320, halfSpan)).toBeCloseTo(320 + gapPosition(2) * halfSpan, 2);
    expect(gapToX(-2, 320, halfSpan)).toBeCloseTo(320 - gapPosition(2) * halfSpan, 2);
    expect(gapToX(400, 320, halfSpan)).toBe(320 + halfSpan);
  });

  it("labels the centre and plus or minus 1, 2 and 5 percent with a true minus sign", () => {
    const labels = ticks.filter((tick) => tick.label).map((tick) => tick.label);
    expect(labels).toEqual(["−5%", "−2%", "−1%", "0", "+1%", "+2%", "+5%"]);
    expect(scaleLabel(-1)).toBe("−1%");
  });

  it("draws ticks on 0.25% steps, sorted and symmetric", () => {
    for (const tick of ticks) expect(Math.round(tick.pct / 0.25) * 0.25).toBe(tick.pct);
    for (let i = 1; i < ticks.length; i++) expect(ticks[i].x).toBeGreaterThan(ticks[i - 1].x);
    const positive = ticks.filter((tick) => tick.pct > 0).map((tick) => tick.pct);
    const negative = ticks.filter((tick) => tick.pct < 0).map((tick) => -tick.pct).reverse();
    expect(positive).toEqual(negative);
    expect(positive).toContain(0.25);
    expect(positive).toContain(10);
  });

  it("thins compressed ticks so none sit closer than the minimum spacing", () => {
    for (let i = 1; i < ticks.length; i++) expect(ticks[i].x - ticks[i - 1].x).toBeGreaterThanOrEqual(minTickSpacing);
    expect(ticks.length).toBeLessThan(81);
  });

  it("keeps the ghost centred inside the noise band and offsets it beyond", () => {
    expect(ghostOffset(null, halfSpan)).toBe(0);
    expect(ghostOffset(0.09, halfSpan)).toBe(0);
    expect(ghostOffset(-0.099, halfSpan)).toBe(0);
    expect(ghostOffset(0.1, halfSpan)).toBeGreaterThan(0);
    expect(ghostOffset(-1.82, halfSpan)).toBeCloseTo(-gapPosition(1.82) * halfSpan, 2);
    expect(ghostOffset(Number.NaN, halfSpan)).toBe(0);
  });
});

describe("gauge model", () => {
  it("chooses the mark from gap, tradability and tone", () => {
    expect(gaugeMark({ gapPct: 1.2, tradable: true, tone: "premium" })).toBe("premium");
    expect(gaugeMark({ gapPct: -1.2, tradable: true, tone: "discount" })).toBe("discount");
    expect(gaugeMark({ gapPct: 0.05, tradable: true, tone: "premium" })).toBe("in_focus");
    expect(gaugeMark({ gapPct: 0.05, tradable: false, tone: "drift" })).toBe("drift");
    expect(gaugeMark({ gapPct: -3, tradable: false, tone: "drift" })).toBe("drift");
    expect(gaugeMark({ gapPct: null, tradable: false, tone: "none" })).toBe("none");
  });

  it("points the arrow up-right for premium and down-left for discount", () => {
    expect(gapArrow(0.5)).toBe("up_right");
    expect(gapArrow(-0.5)).toBe("down_left");
    expect(gapArrow(0.05)).toBeNull();
    expect(gapArrow(null)).toBeNull();
  });

  it("builds the tradable readout", () => {
    const segments = readoutSegments({
      gapPct: -1.82,
      tradable: true,
      readout: { tokenPriceUsd: 153.43, realPriceUsd: 156.25, refAt: Date.UTC(2026, 11, 3, 19, 31, 7), session: "open" },
    });
    expect(segments).toEqual(["−1.82%", "token $153.43", "real $156.25", "ref 14:31:07 ET", "OPEN"]);
  });

  it("labels the reference as fair value when not tradable and handles missing fields", () => {
    const segments = readoutSegments({
      gapPct: null,
      tradable: false,
      readout: { tokenPriceUsd: 10, realPriceUsd: null, refAt: null, session: "closed" },
    });
    expect(segments).toEqual(["gap n/a", "token $10.00", "fair n/a", "ref n/a", "CLOSED"]);
  });

  it("maps sessions to readout labels", () => {
    expect(sessionLabel("pre")).toBe("PRE-MARKET");
    expect(sessionLabel("post")).toBe("AFTER HOURS");
    expect(sessionLabel(null)).toBe("SESSION N/A");
  });

  it("titles drift honestly and adds the countdown when the market is closed", () => {
    const closed = gaugeHeading({ tradable: false, tone: "drift", label: "Drift", detail: "Market closed.", opensIn: "14h 22m" });
    expect(closed).toEqual({ title: DRIFT_TITLE, note: "Opens in 14h 22m" });
    const stale = gaugeHeading({ tradable: false, tone: "drift", label: "Stale", detail: "Reference price is out of date.", opensIn: null });
    expect(stale).toEqual({ title: "Stale", note: "Reference price is out of date." });
    const open = gaugeHeading({ tradable: true, tone: "premium", label: "Premium", detail: "Token trades above the real price.", opensIn: "1h" });
    expect(open.title).toBe("Premium");
  });

  it("writes a complete accessible label", () => {
    const label = gaugeAriaLabel({
      ticker: "NVDA",
      heading: { title: DRIFT_TITLE, note: "Opens in 14h 22m" },
      segments: ["−1.82%", "token $153.43"],
      tradable: false,
    });
    expect(label).toBe(`NVDA parallax gauge. ${DRIFT_TITLE}. Opens in 14h 22m. −1.82%, token $153.43. Not tradable.`);
  });
});
