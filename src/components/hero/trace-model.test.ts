import { describe, expect, it } from "vitest";
import { downsample } from "@/lib/queries/trace";
import { traceGeometry } from "./trace-model";

const point = (t: number, real: number, gapPct: number, open = true) => ({ t, real, token: real * (1 + gapPct / 100), gapPct, open });

describe("traceGeometry", () => {
  it("needs two points over a real time span", () => {
    expect(traceGeometry([point(0, 100, 1)], 100, 50)).toBeNull();
    expect(traceGeometry([point(5, 100, 1), point(5, 100, 1)], 100, 50)).toBeNull();
  });

  it("draws both lines edge to edge and colours each band by the gap sign", () => {
    const geometry = traceGeometry([point(0, 100, 1), point(10, 100, 1), point(20, 100, -1)], 200, 100)!;
    expect(geometry.tokenPath.startsWith("M0.0,")).toBe(true);
    expect(geometry.realPath).toContain("L200.0,");
    expect(geometry.bands.map((band) => band.sign)).toEqual([1]);
    expect(geometry.last.x).toBe(200);
    expect(geometry.last.tokenY).toBeGreaterThan(geometry.last.realY);
  });

  it("keeps every price inside the padded range", () => {
    const geometry = traceGeometry([point(0, 100, 2), point(10, 104, -3)], 100, 100)!;
    expect(geometry.min).toBeLessThan(100);
    expect(geometry.max).toBeGreaterThan(104);
  });

  it("marks closed-market stretches, including one that runs to the end", () => {
    const geometry = traceGeometry([point(0, 1, 0, true), point(10, 1, 0, false), point(20, 1, 0, true), point(30, 1, 0, false), point(40, 1, 0, false)], 40, 10)!;
    expect(geometry.closedSpans).toEqual([
      { x: 10, width: 10 },
      { x: 30, width: 10 },
    ]);
  });
});

describe("downsample", () => {
  it("keeps the first and last points and caps the count", () => {
    const input = Array.from({ length: 1000 }, (_, i) => i);
    const output = downsample(input, 10);
    expect(output).toHaveLength(10);
    expect(output[0]).toBe(0);
    expect(output[9]).toBe(999);
    expect(downsample([1, 2], 10)).toEqual([1, 2]);
  });
});
