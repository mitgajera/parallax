import { compactUsd, usd } from "@/components/app/fmt";
import type { Candle, HolderCountPoint, ReferencePoint } from "@/lib/market-activity/types";

const HOUR_MS = 3_600_000;

export function priceDomain(candles: Candle[], reference: ReferencePoint[]): [number, number] | null {
  const values = [...candles.flatMap((c) => [c.h, c.l]), ...reference.map((r) => r.price)].filter((v) => Number.isFinite(v) && v > 0);
  if (values.length === 0) return null;
  const lo = Math.min(...values);
  const hi = Math.max(...values);
  const pad = (hi - lo) * 0.08 || hi * 0.005;
  return [lo - pad, hi + pad];
}

export function priceTicks(lo: number, hi: number, count = 4): number[] {
  if (!(hi > lo)) return [];
  const raw = (hi - lo) / count;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw) ?? raw;
  const out: number[] = [];
  for (let v = Math.ceil(lo / step) * step; v <= hi + 1e-9; v += step) out.push(Number(v.toFixed(6)));
  return out;
}

export interface ReferenceRun {
  open: boolean;
  points: ReferencePoint[];
}

export function referenceRuns(points: ReferencePoint[]): ReferenceRun[] {
  const runs: ReferenceRun[] = [];
  let prev: ReferencePoint | null = null;
  for (const point of points) {
    const last = runs.at(-1);
    const contiguous = prev !== null && point.t - prev.t <= HOUR_MS;
    if (last && contiguous && last.open === point.open) last.points.push(point);
    else runs.push({ open: point.open, points: contiguous && prev ? [prev, point] : [point] });
    prev = point;
  }
  return runs;
}

export function referenceAt(points: ReferencePoint[], t: number): ReferencePoint | null {
  return points.find((p) => p.t === t) ?? null;
}

export function holderSpark(points: HolderCountPoint[], width: number, height: number): string {
  if (points.length < 2) return "";
  const t0 = points[0].t;
  const t1 = points[points.length - 1].t;
  const counts = points.map((p) => p.count);
  const lo = Math.min(...counts);
  const hi = Math.max(...counts);
  const x = (t: number) => (t1 === t0 ? 0 : ((t - t0) / (t1 - t0)) * width);
  const y = (c: number) => (hi === lo ? height / 2 : height - ((c - lo) / (hi - lo)) * height);
  return points.map((p, i) => `${i ? "L" : "M"}${x(p.t).toFixed(1)},${y(p.count).toFixed(1)}`).join("");
}

export function tradeSizeLabel(sizeUsd: number): string {
  return sizeUsd < 10_000 ? usd(sizeUsd) : compactUsd(sizeUsd);
}
