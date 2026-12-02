import { describe, expect, it } from "vitest";
import { FLAT_MOVE_THRESHOLD_PCT, impliedOpen, scoreWeekendSignal } from "./weekend";

describe("impliedOpen", () => {
  it("scales the Friday close by the token's weekend move", () => {
    expect(impliedOpen({ fridayClose: 200, tokenAtFridayClose: 198, tokenNow: 201.96 })).toBeCloseTo(204, 10);
    expect(impliedOpen({ fridayClose: 156.67, tokenAtFridayClose: 150, tokenNow: 150 })).toBe(156.67);
  });

  it("rejects non-positive or non-finite input", () => {
    expect(() => impliedOpen({ fridayClose: 0, tokenAtFridayClose: 1, tokenNow: 1 })).toThrow(RangeError);
    expect(() => impliedOpen({ fridayClose: 1, tokenAtFridayClose: -1, tokenNow: 1 })).toThrow(RangeError);
    expect(() => impliedOpen({ fridayClose: 1, tokenAtFridayClose: 1, tokenNow: Number.NaN })).toThrow(RangeError);
  });
});

describe("scoreWeekendSignal", () => {
  it("scores a correct up call", () => {
    const score = scoreWeekendSignal({ fridayClose: 200, impliedOpen: 204, actualOpen: 203 });
    expect(score.impliedMovePct).toBeCloseTo(2, 12);
    expect(score.actualMovePct).toBeCloseTo(1.5, 12);
    expect(score.errorPct).toBeCloseTo(0.5, 12);
    expect(score.directionCorrect).toBe(true);
  });

  it("scores a wrong direction call with a negative error", () => {
    const score = scoreWeekendSignal({ fridayClose: 100, impliedOpen: 99, actualOpen: 101 });
    expect(score.impliedMovePct).toBeCloseTo(-1, 12);
    expect(score.actualMovePct).toBeCloseTo(1, 12);
    expect(score.errorPct).toBeCloseTo(-2, 12);
    expect(score.directionCorrect).toBe(false);
  });

  it("treats moves under 0.05 points as flat and matches flat with flat", () => {
    expect(FLAT_MOVE_THRESHOLD_PCT).toBe(0.05);
    expect(scoreWeekendSignal({ fridayClose: 100, impliedOpen: 100.04, actualOpen: 99.97 }).directionCorrect).toBe(true);
    expect(scoreWeekendSignal({ fridayClose: 100, impliedOpen: 100, actualOpen: 100 }).directionCorrect).toBe(true);
  });

  it("does not match flat with a real move", () => {
    expect(scoreWeekendSignal({ fridayClose: 100, impliedOpen: 100.04, actualOpen: 100.06 }).directionCorrect).toBe(false);
    expect(scoreWeekendSignal({ fridayClose: 100, impliedOpen: 99.9, actualOpen: 100.01 }).directionCorrect).toBe(false);
  });

  it("rejects non-positive or non-finite input", () => {
    expect(() => scoreWeekendSignal({ fridayClose: 0, impliedOpen: 1, actualOpen: 1 })).toThrow(RangeError);
    expect(() => scoreWeekendSignal({ fridayClose: 1, impliedOpen: Number.NaN, actualOpen: 1 })).toThrow(RangeError);
    expect(() => scoreWeekendSignal({ fridayClose: 1, impliedOpen: 1, actualOpen: -2 })).toThrow(RangeError);
  });
});
