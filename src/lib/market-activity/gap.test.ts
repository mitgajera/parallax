import { describe, expect, it } from "vitest";
import { HOLE_MS, linePath } from "@/components/board/gap-chart-geometry";
import { GAP_RANGES, gapRangeSpec, noDataSpans, packGapHistory, splitRuns, unpackGapHistory, windowStart } from "./gap";

const MIN = 60_000;
const HOUR = 60 * MIN;
const NOW = Date.parse("2026-12-11T15:02:00Z");

describe("gap ranges", () => {
  it("offers 6H to 30D with coarser buckets for longer windows and a bounded payload", () => {
    expect(GAP_RANGES.map((r) => r.label)).toEqual(["6H", "24H", "3D", "7D", "30D"]);
    for (let i = 1; i < GAP_RANGES.length; i++) expect(GAP_RANGES[i].bucketMs).toBeGreaterThanOrEqual(GAP_RANGES[i - 1].bucketMs);
    for (const r of GAP_RANGES) expect((r.hours * HOUR) / r.bucketMs).toBeLessThanOrEqual(720);
    expect(gapRangeSpec("7d")?.bucketMs).toBe(30 * MIN);
    for (const r of GAP_RANGES) expect(r.holeMs).toBe(3 * r.bucketMs);
    expect(gapRangeSpec("1y")).toBeNull();
    expect(gapRangeSpec(null)).toBeNull();
  });
});

describe("packGapHistory / unpackGapHistory", () => {
  const spec = gapRangeSpec("6h")!;
  const from = windowStart(spec, NOW);

  it("packs buckets as indexes with rounded gaps and one session code per slot", () => {
    const wire = packGapHistory(
      [
        { mint: "A", k: from + 5 * MIN, g: -1.23456, session: "pre" },
        { mint: "A", k: from, g: -1, session: "closed" },
        { mint: "B", k: from + 5 * MIN, g: 0.5, session: "open" },
        { mint: "A", k: from - 5 * MIN, g: 9, session: "open" },
        { mint: "A", k: from + 10 * MIN, g: Number.NaN, session: "open" },
      ],
      spec,
      NOW,
      123,
    );
    expect(wire.from).toBe(from);
    expect(wire.from % spec.bucketMs).toBe(0);
    expect(wire.since).toBe(123);
    expect(wire.series).toEqual([
      { mint: "A", i: [0, 1], g: [-1, -1.235] },
      { mint: "B", i: [1], g: [0.5] },
    ]);
    expect(wire.s.slice(0, 3)).toBe("cp-");
    expect(wire.s.length).toBe(Math.ceil((NOW - from) / spec.bucketMs));
  });

  it("marks a slot open only when most issuers' buckets are open", () => {
    const wire = packGapHistory(
      [
        { mint: "A", k: from, g: 1, session: "open" },
        { mint: "B", k: from, g: 1, session: "pre" },
        { mint: "A", k: from + 5 * MIN, g: 1, session: "open" },
        { mint: "B", k: from + 5 * MIN, g: 1, session: "open" },
        { mint: "C", k: from + 5 * MIN, g: 1, session: "pre" },
        { mint: "A", k: from + 10 * MIN, g: 1, session: "post" },
        { mint: "B", k: from + 10 * MIN, g: 1, session: "post" },
        { mint: "C", k: from + 10 * MIN, g: 1, session: "open" },
      ],
      spec,
      NOW,
      null,
    );
    expect(wire.s.slice(0, 3)).toBe("poa");
  });

  it("unpacks to bucket points capped at now and merges open slots into bands", () => {
    const last = Math.ceil((NOW - from) / spec.bucketMs) - 1;
    const wire = packGapHistory(
      [
        { mint: "A", k: from, g: 1, session: "open" },
        { mint: "A", k: from + 5 * MIN, g: 2, session: "open" },
        { mint: "A", k: from + 15 * MIN, g: 3, session: "open" },
        { mint: "A", k: from + last * spec.bucketMs, g: 4, session: "closed" },
      ],
      spec,
      NOW,
      null,
    );
    const { series, sessions, bands } = unpackGapHistory(wire);
    const pts = series.get("A")!;
    expect(pts[0]).toEqual({ k: from, t: from + 2.5 * MIN, g: 1 });
    expect(pts.at(-1)!.t).toBeLessThanOrEqual(NOW);
    expect(sessions[from]).toBe("open");
    expect(sessions[from + 10 * MIN]).toBeUndefined();
    expect(bands).toEqual([
      { from, to: from + 10 * MIN },
      { from: from + 15 * MIN, to: from + 20 * MIN },
    ]);
  });
});

describe("splitRuns", () => {
  it("breaks the line where points are further apart than the hole threshold", () => {
    const pts = [0, 5, 10, 60, 65].map((m) => ({ t: m * MIN }));
    expect(splitRuns(pts, 15 * MIN).map((run) => run.length)).toEqual([3, 2]);
    expect(splitRuns([], 15 * MIN)).toEqual([]);
  });

  it("bridges at most two empty buckets and never a long outage", () => {
    const spec = gapRangeSpec("30d")!;
    const mids = [0, 1, 4, 8].map((h) => ({ t: h * HOUR + HOUR / 2 }));
    expect(splitRuns(mids, spec.holeMs).map((run) => run.length)).toEqual([3, 1]);
    const outage = [0, 6].map((h) => ({ t: h * HOUR }));
    expect(splitRuns(outage, spec.holeMs)).toHaveLength(2);
  });

  it("hatches every place where the line is broken", () => {
    const holeMs = 15 * MIN;
    const pts = [0, 5, 10, 40, 45, 120, 200].map((m) => ({ t: m * MIN }));
    const runs = splitRuns(pts, holeMs);
    const spans = noDataSpans(pts.map((p) => p.t), 0, 200 * MIN, holeMs);
    for (let i = 1; i < runs.length; i++) {
      const end = runs[i - 1].at(-1)!.t;
      const start = runs[i][0].t;
      expect(spans.some((span) => span.from <= end && span.to >= start)).toBe(true);
    }
    expect(spans).toHaveLength(runs.length - 1);
  });
});

describe("noDataSpans", () => {
  const from = 0;
  const to = 6 * HOUR;
  const every5 = (a: number, b: number) => Array.from({ length: (b - a) / 5 + 1 }, (_, i) => (a + i * 5) * MIN);

  it("marks the leading, inner and trailing holes but not small jitter", () => {
    const times = [...every5(60, 120), ...every5(200, 300)];
    expect(noDataSpans(times, from, to, 15 * MIN)).toEqual([
      { from: 0, to: 60 * MIN },
      { from: 120 * MIN, to: 200 * MIN },
      { from: 300 * MIN, to: 360 * MIN },
    ]);
    expect(noDataSpans(every5(0, 360).filter((t) => t !== 100 * MIN), from, to, 15 * MIN)).toEqual([]);
  });

  it("treats an empty window as entirely missing and ignores points outside it", () => {
    expect(noDataSpans([], from, to, 20 * MIN)).toEqual([{ from, to }]);
    expect(noDataSpans([-HOUR, 7 * HOUR], from, to, 20 * MIN)).toEqual([{ from, to }]);
  });
});

describe("quick view chart rule", () => {
  it("breaks the line exactly where it hatches", () => {
    const minutes = [0, 30, 60, 90, 240, 270, 300, 500];
    const points = minutes.map((m) => ({ t: m * MIN, gap: 1, open: false }));
    const segments = linePath(points, { x: (t) => t / MIN, y: (v) => v }).split("M").length - 1;
    const spans = noDataSpans(points.map((p) => p.t), 0, 500 * MIN, HOLE_MS);
    expect(segments).toBe(spans.length + 1);
  });
});
