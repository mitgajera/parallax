import { describe, expect, it } from "vitest";
import { gapPosition } from "./gap-bar";

describe("gapPosition", () => {
  it("is zero at par and symmetric", () => {
    expect(gapPosition(0)).toBe(0);
    expect(gapPosition(1.5)).toBeCloseTo(-gapPosition(-1.5), 12);
  });

  it("is monotonic and log-compressed, filling the bar at 10%", () => {
    const values = [0.1, 0.25, 0.5, 1, 2, 5, 10].map(gapPosition);
    for (let i = 1; i < values.length; i++) expect(values[i]).toBeGreaterThan(values[i - 1]);
    expect(gapPosition(10)).toBeCloseTo(1, 12);
    expect(gapPosition(1)).toBeGreaterThan(0.3);
  });

  it("clamps beyond full scale", () => {
    expect(gapPosition(263)).toBe(1);
    expect(gapPosition(-80)).toBe(-1);
  });
});
