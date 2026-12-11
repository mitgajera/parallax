export interface GapPoint {
  t: number;
  gap: number;
  open: boolean;
}

export const WINDOW_MS = 72 * 3600_000;
export const HOLE_MS = 90 * 60_000;

export interface Scale {
  x: (t: number) => number;
  y: (v: number) => number;
}

export interface Hole {
  x1: number;
  x2: number;
  y1: number;
  y2: number;
}

export interface Band {
  x: number;
  width: number;
}

const f = (n: number) => n.toFixed(1);

function smooth(points: readonly (readonly [number, number])[]): string {
  if (points.length === 1) return `M${f(points[0][0])},${f(points[0][1])}h.1`;
  let d = `M${f(points[0][0])},${f(points[0][1])}`;
  const t = 0.18;
  for (let i = 1; i < points.length; i++) {
    const p0 = points[i - 2] ?? points[i - 1];
    const p1 = points[i - 1];
    const p2 = points[i];
    const p3 = points[i + 1] ?? p2;
    d += `C${f(p1[0] + (p2[0] - p0[0]) * t)},${f(p1[1] + (p2[1] - p0[1]) * t)} ${f(p2[0] - (p3[0] - p1[0]) * t)},${f(p2[1] - (p3[1] - p1[1]) * t)} ${f(p2[0])},${f(p2[1])}`;
  }
  return d;
}

/** One smoothed run per stretch of data; stretches are split wherever two points are more than 90 minutes apart. */
export function linePath(points: readonly GapPoint[], scale: Scale): string {
  const runs: [number, number][][] = [[]];
  points.forEach((point, i) => {
    if (i > 0 && point.t - points[i - 1].t > HOLE_MS) runs.push([]);
    runs[runs.length - 1].push([scale.x(point.t), scale.y(point.gap)]);
  });
  return runs
    .filter((run) => run.length > 0)
    .map(smooth)
    .join("");
}

export function holes(points: readonly GapPoint[], scale: Scale): Hole[] {
  const out: Hole[] = [];
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1];
    const b = points[i];
    if (b.t - a.t <= HOLE_MS) continue;
    out.push({ x1: scale.x(a.t), x2: scale.x(b.t), y1: scale.y(a.gap), y2: scale.y(b.gap) });
  }
  return out;
}

export function openBands(points: readonly GapPoint[], scale: Scale): Band[] {
  const out: Band[] = [];
  let start: number | null = null;
  points.forEach((point, i) => {
    if (point.open && start === null) start = point.t;
    if ((!point.open || i === points.length - 1) && start !== null) {
      out.push({ x: scale.x(start), width: Math.max(2, scale.x(point.t) - scale.x(start)) });
      start = null;
    }
  });
  return out;
}

export function makeScale(points: readonly GapPoint[], now: number, width: number, height: number, pad: number, headroom = 0): Scale {
  const values = points.map((point) => point.gap);
  const lo = Math.min(0, ...values) - headroom;
  const hi = Math.max(0, ...values) + headroom;
  const span = hi - lo || 1;
  const t0 = now - WINDOW_MS;
  return {
    x: (t) => ((t - t0) / WINDOW_MS) * width,
    y: (v) => pad + (height - pad * 2) * (1 - (v - lo) / span),
  };
}

const HOUR_MS = 3_600_000;

/** Hourly gaps packed for the wire: first hour, one gap per hour slot (null where no snapshot), and an open flag per slot. */
export interface PackedSeries {
  h: number;
  g: (number | null)[];
  o: string;
}

export function packHourly(hours: readonly { hour: number; gap: number; open: boolean }[]): PackedSeries | null {
  if (hours.length === 0) return null;
  const first = hours[0].hour;
  const g: (number | null)[] = new Array(hours[hours.length - 1].hour - first + 1).fill(null);
  const o: string[] = new Array(g.length).fill("0");
  for (const { hour, gap, open } of hours) {
    g[hour - first] = Math.round(gap * 100) / 100;
    o[hour - first] = open ? "1" : "0";
  }
  return { h: first, g, o: o.join("") };
}

export function unpackHourly(packed: PackedSeries): GapPoint[] {
  const out: GapPoint[] = [];
  packed.g.forEach((gap, i) => {
    if (gap !== null) out.push({ t: (packed.h + i) * HOUR_MS, gap, open: packed.o[i] === "1" });
  });
  return out;
}
