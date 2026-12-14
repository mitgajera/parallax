import { describe, expect, it } from "vitest";
import { isSuperseded } from "./opportunities";

const SELL = { snapshotObservedAt: 1_000, side: "sell_token" as const, grossPct: 1.5, bestNetPct: 1, quotedGapPct: 1.25 };
const BUY = { snapshotObservedAt: 1_000, side: "buy_token" as const, grossPct: 2, bestNetPct: 1.5, quotedGapPct: -2 };
const at = (observedAt: number, gapPct: number | null, verdict: "premium" | "drift" | null = "premium") => ({ observedAt, gapPct, verdict });

describe("isSuperseded", () => {
  it("keeps an opportunity when no newer snapshot exists", () => {
    expect(isSuperseded(SELL, null)).toBe(false);
    expect(isSuperseded(SELL, at(1_000, -2))).toBe(false);
    expect(isSuperseded(SELL, at(900, -2))).toBe(false);
  });

  it("keeps it when the newer snapshot shows the same gap", () => {
    expect(isSuperseded(SELL, at(2_000, 1.25))).toBe(false);
    expect(isSuperseded(BUY, at(2_000, -2))).toBe(false);
  });

  it("drops it when the gap flips sign or closes", () => {
    expect(isSuperseded(SELL, at(2_000, -0.59))).toBe(true);
    expect(isSuperseded(BUY, at(2_000, 0.3))).toBe(true);
    expect(isSuperseded(SELL, at(2_000, 0))).toBe(true);
  });

  it("drops it once the shrunk gap no longer covers the quoted cost", () => {
    // SELL costs 0.5 of a 1.5 gross: gross falls to the cost when the snapshot gap falls to a third of 1.25.
    expect(isSuperseded(SELL, at(2_000, 0.5))).toBe(false);
    expect(isSuperseded(SELL, at(2_000, 0.25))).toBe(true);
    // BUY costs 0.5 of a 2 gross: gross falls to the cost at a quarter of the quoted gap.
    expect(isSuperseded(BUY, at(2_000, -0.75))).toBe(false);
    expect(isSuperseded(BUY, at(2_000, -0.25))).toBe(true);
  });

  it("drops it when the newer snapshot is drift or has no gap", () => {
    expect(isSuperseded(SELL, at(2_000, 1.5, "drift"))).toBe(true);
    expect(isSuperseded(SELL, at(2_000, null))).toBe(true);
    expect(isSuperseded(SELL, at(2_000, Number.NaN))).toBe(true);
  });

  it("only checks direction when there is no positive net edge or no quoted gap", () => {
    for (const opportunity of [{ ...SELL, bestNetPct: null }, { ...SELL, bestNetPct: -0.3 }, { ...SELL, bestNetPct: 0 }, { ...SELL, quotedGapPct: null }]) {
      expect(isSuperseded(opportunity, at(2_000, 0.01))).toBe(false);
      expect(isSuperseded(opportunity, at(2_000, -0.01))).toBe(true);
    }
  });
});
