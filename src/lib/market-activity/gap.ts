const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;

export type GapRangeId = "6h" | "24h" | "3d" | "7d" | "30d";

export interface GapRangeSpec {
  id: GapRangeId;
  label: string;
  hours: number;
  bucketMs: number;
  holeMs: number;
  ttlMs: number;
}

// A line may cross at most two empty buckets; any longer silence is broken and hatched.
export const EMPTY_BUCKETS_BRIDGED = 2;

const range = (id: GapRangeId, label: string, hours: number, bucketMs: number, ttlMs: number): GapRangeSpec => ({ id, label, hours, bucketMs, holeMs: EMPTY_BUCKETS_BRIDGED * bucketMs + bucketMs, ttlMs });

export const GAP_RANGES: readonly GapRangeSpec[] = [
  range("6h", "6H", 6, 5 * MINUTE_MS, 60_000),
  range("24h", "24H", 24, 5 * MINUTE_MS, 2 * MINUTE_MS),
  range("3d", "3D", 72, 15 * MINUTE_MS, 5 * MINUTE_MS),
  range("7d", "7D", 168, 30 * MINUTE_MS, 10 * MINUTE_MS),
  range("30d", "30D", 720, HOUR_MS, 15 * MINUTE_MS),
];

export const DEFAULT_GAP_RANGE: GapRangeId = "3d";

export function gapRangeSpec(id: string | null | undefined): GapRangeSpec | null {
  return GAP_RANGES.find((spec) => spec.id === id) ?? null;
}

export interface GapBucketRow {
  mint: string;
  k: number;
  g: number;
  session: string;
}

export interface GapHistoryWire {
  range: GapRangeId;
  from: number;
  to: number;
  bucketMs: number;
  since: number | null;
  series: { mint: string; i: number[]; g: number[] }[];
  s: string;
}

const SESSION_CODES: Record<string, string> = { open: "o", pre: "p", post: "a", closed: "c" };
const SESSION_NAMES: Record<string, string> = { o: "open", p: "pre", a: "post", c: "closed" };

function majorityCode(tally: Map<string, number>): string {
  let best = "-";
  let count = 0;
  for (const [code, n] of tally) {
    if (n > count || (n === count && best === "o")) {
      best = code;
      count = n;
    }
  }
  return best;
}

export function windowStart(spec: GapRangeSpec, now: number): number {
  return Math.floor((now - spec.hours * HOUR_MS) / spec.bucketMs) * spec.bucketMs;
}

export function packGapHistory(rows: readonly GapBucketRow[], spec: GapRangeSpec, now: number, since: number | null): GapHistoryWire {
  const from = windowStart(spec, now);
  const slots = Math.ceil((now - from) / spec.bucketMs);
  const votes = Array.from({ length: slots }, () => new Map<string, number>());
  const byMint = new Map<string, { i: number[]; g: number[] }>();
  for (const row of [...rows].sort((a, b) => a.k - b.k)) {
    const i = Math.round((row.k - from) / spec.bucketMs);
    if (i < 0 || i >= slots || !Number.isFinite(row.g)) continue;
    let series = byMint.get(row.mint);
    if (!series) byMint.set(row.mint, (series = { i: [], g: [] }));
    if (series.i.at(-1) === i) continue;
    series.i.push(i);
    series.g.push(Math.round(row.g * 1000) / 1000);
    const code = SESSION_CODES[row.session] ?? "c";
    votes[i].set(code, (votes[i].get(code) ?? 0) + 1);
  }
  const sessions = votes.map((tally) => majorityCode(tally));
  return {
    range: spec.id,
    from,
    to: now,
    bucketMs: spec.bucketMs,
    since,
    series: [...byMint.entries()].map(([mint, series]) => ({ mint, ...series })),
    s: sessions.join(""),
  };
}

export interface GapBucketPoint {
  k: number;
  t: number;
  g: number;
}

export interface TimeSpan {
  from: number;
  to: number;
}

export interface UnpackedGapHistory {
  series: Map<string, GapBucketPoint[]>;
  sessions: Record<number, string>;
  bands: TimeSpan[];
}

export function unpackGapHistory(wire: GapHistoryWire): UnpackedGapHistory {
  const { from, to, bucketMs } = wire;
  const series = new Map<string, GapBucketPoint[]>();
  for (const { mint, i, g } of wire.series) {
    series.set(
      mint,
      i.map((index, n) => {
        const k = from + index * bucketMs;
        return { k, t: Math.min(k + bucketMs / 2, to), g: g[n] };
      }),
    );
  }
  const sessions: Record<number, string> = {};
  const bands: TimeSpan[] = [];
  [...wire.s].forEach((code, index) => {
    const k = from + index * bucketMs;
    if (code !== "-") sessions[k] = SESSION_NAMES[code] ?? "closed";
    if (code !== "o") return;
    const end = Math.min(k + bucketMs, to);
    const last = bands.at(-1);
    if (last && last.to === k) last.to = end;
    else bands.push({ from: k, to: end });
  });
  return { series, sessions, bands };
}

export function splitRuns<T extends { t: number }>(points: readonly T[], holeMs: number): T[][] {
  const runs: T[][] = [];
  points.forEach((point, i) => {
    if (i === 0 || point.t - points[i - 1].t > holeMs) runs.push([]);
    runs[runs.length - 1].push(point);
  });
  return runs;
}

export function noDataSpans(times: readonly number[], from: number, to: number, holeMs: number): TimeSpan[] {
  const sorted = [...new Set(times)].filter((t) => t >= from && t <= to).sort((a, b) => a - b);
  if (sorted.length === 0) return [{ from, to }];
  const spans: TimeSpan[] = [];
  if (sorted[0] - from > holeMs) spans.push({ from, to: sorted[0] });
  for (let i = 1; i < sorted.length; i++) if (sorted[i] - sorted[i - 1] > holeMs) spans.push({ from: sorted[i - 1], to: sorted[i] });
  if (to - sorted[sorted.length - 1] > holeMs) spans.push({ from: sorted[sorted.length - 1], to });
  return spans;
}
