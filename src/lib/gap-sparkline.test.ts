import { describe, expect, it } from "vitest";
import { downsample, sparkGeometry, SPARK_BUCKET_MS } from "./gap-sparkline";

describe("downsample", () => {
  it("keeps the latest point per bucket, in time order", () => {
    const points = [
      { t: SPARK_BUCKET_MS + 10, gapPct: 2, open: true },
      { t: 5, gapPct: 1, open: false },
      { t: 20, gapPct: 3, open: false },
      { t: SPARK_BUCKET_MS + 5, gapPct: 9, open: true },
    ];
    expect(downsample(points)).toEqual([
      { t: 20, gapPct: 3, open: false },
      { t: SPARK_BUCKET_MS + 10, gapPct: 2, open: true },
    ]);
  });

  it("drops non-finite values", () => {
    expect(downsample([{ t: 1, gapPct: Number.NaN, open: true }])).toEqual([]);
  });
});

describe("sparkGeometry", () => {
  it("needs at least two points", () => {
    expect(sparkGeometry([{ t: 0, gapPct: 1, open: true }], 100, 40)).toBeNull();
  });

  it("always includes zero in the range so the baseline is drawn", () => {
    const geometry = sparkGeometry(
      [
        { t: 0, gapPct: 1, open: true },
        { t: 10, gapPct: 3, open: true },
      ],
      100,
      40,
      0,
    );
    expect(geometry).toMatchObject({ min: 0, max: 3, zeroY: 40 });
    expect(geometry?.path).toBe("M0.0,26.7L100.0,0.0");
  });
});
