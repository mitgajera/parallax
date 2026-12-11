import { describe, expect, it } from "vitest";
import { verdictView } from "./verdict";

describe("verdictView", () => {
  it("labels tradable premium, discount and in-focus gaps", () => {
    expect(verdictView({ gapPct: 1.2, verdict: "premium", driftReason: null })).toMatchObject({ tone: "premium", tradable: true, label: "Premium" });
    expect(verdictView({ gapPct: -1.2, verdict: "premium", driftReason: null })).toMatchObject({ tone: "discount", tradable: true, label: "Discount" });
    expect(verdictView({ gapPct: 0.05, verdict: "premium", driftReason: null })).toMatchObject({ label: "In focus", tradable: true });
  });

  it("never marks drift as tradable, whatever the gap", () => {
    for (const driftReason of ["market_closed", "pre_market", "post_market", "stale_reference", "stale_token", "implausible_gap"] as const) {
      const view = verdictView({ gapPct: -3, verdict: "drift", driftReason });
      expect(view.tone).toBe("drift");
      expect(view.tradable).toBe(false);
    }
    expect(verdictView({ gapPct: 263, verdict: "drift", driftReason: "implausible_gap" }).label).toBe("Check");
  });

  it("explains a missing reference", () => {
    expect(verdictView({ gapPct: null, verdict: null, driftReason: null })).toMatchObject({ tone: "none", tradable: false, label: "No reference" });
    expect(verdictView({ gapPct: null, verdict: null, driftReason: null, referenceSymbol: "NVDA" }).label).toBe("No reference");
  });

  it("says a Hong Kong listing has no reference feed instead of a generic gap", () => {
    expect(verdictView({ gapPct: null, verdict: null, driftReason: null, referenceSymbol: "1299.HK" })).toEqual({
      tone: "none",
      tradable: false,
      label: "HK listing",
      detail: "No USD share price for this Hong Kong listing right now.",
    });
    expect(verdictView({ gapPct: 1.2, verdict: "premium", driftReason: null, referenceSymbol: "1299.HK" }).label).toBe("Premium");
  });

  it("shows a listed pre-IPO company without inventing a gap", () => {
    const view = verdictView({ gapPct: null, verdict: null, driftReason: null, listedAs: "SPCX" });
    expect(view).toMatchObject({ tone: "none", tradable: false, label: "Listed" });
    expect(view.detail).toContain("SPCX");
  });

  it("keeps a listed pre-IPO row non-tradable even if a gap appears", () => {
    expect(verdictView({ gapPct: 4, verdict: "premium", driftReason: null, listedAs: "SPCX" })).toMatchObject({ tradable: false, label: "Listed" });
  });

  it("never marks a foreign listing tradable", () => {
    const view = verdictView({ gapPct: -0.07, verdict: "drift", driftReason: "foreign_session", referenceSymbol: "700.HK" });
    expect(view).toMatchObject({ tone: "drift", tradable: false, label: "Drift" });
    expect(view.detail).toContain("never shown as tradable");
  });
});
