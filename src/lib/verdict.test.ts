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
  });
});
