export interface SparkPoint {
  t: number;
  gapPct: number;
  open: boolean;
}

export const SPARK_BUCKET_MS = 30 * 60 * 1000;

export function downsample(points: readonly SparkPoint[], bucketMs = SPARK_BUCKET_MS): SparkPoint[] {
  const buckets = new Map<number, SparkPoint>();
  for (const point of points) {
    if (!Number.isFinite(point.t) || !Number.isFinite(point.gapPct)) continue;
    const key = Math.floor(point.t / bucketMs);
    const current = buckets.get(key);
    if (!current || point.t >= current.t) buckets.set(key, point);
  }
  return [...buckets.values()].sort((a, b) => a.t - b.t);
}

export interface SparkGeometry {
  path: string;
  zeroY: number;
  min: number;
  max: number;
}

export function sparkGeometry(points: readonly SparkPoint[], width: number, height: number, pad = 4): SparkGeometry | null {
  if (points.length < 2) return null;
  const values = points.map((point) => point.gapPct);
  const min = Math.min(0, ...values);
  const max = Math.max(0, ...values);
  const span = max - min || 1;
  const t0 = points[0].t;
  const tSpan = points[points.length - 1].t - t0 || 1;
  const x = (t: number) => pad + ((t - t0) / tSpan) * (width - pad * 2);
  const y = (v: number) => pad + ((max - v) / span) * (height - pad * 2);
  const path = points.map((point, index) => `${index === 0 ? "M" : "L"}${x(point.t).toFixed(1)},${y(point.gapPct).toFixed(1)}`).join("");
  return { path, zeroY: y(0), min, max };
}
