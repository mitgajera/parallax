import type { TracePoint } from "@/lib/queries/trace";

export interface TraceGeometry {
  tokenPath: string;
  realPath: string;
  bands: { d: string; sign: 1 | -1 }[];
  closedSpans: { x: number; width: number }[];
  last: { x: number; tokenY: number; realY: number };
  min: number;
  max: number;
}

const PAD_RATIO = 0.18;

export function traceGeometry(points: TracePoint[], width: number, height: number): TraceGeometry | null {
  if (points.length < 2) return null;
  const t0 = points[0].t;
  const t1 = points[points.length - 1].t;
  if (t1 <= t0) return null;

  let lo = Infinity;
  let hi = -Infinity;
  for (const point of points) {
    lo = Math.min(lo, point.token, point.real);
    hi = Math.max(hi, point.token, point.real);
  }
  const span = hi - lo || Math.abs(hi) * 0.01 || 1;
  const min = lo - span * PAD_RATIO;
  const max = hi + span * PAD_RATIO;

  const x = (t: number) => ((t - t0) / (t1 - t0)) * width;
  const y = (v: number) => height - ((v - min) / (max - min)) * height;
  const fmt = (n: number) => n.toFixed(1);
  const path = (pick: (p: TracePoint) => number) =>
    points.map((p, i) => `${i === 0 ? "M" : "L"}${fmt(x(p.t))},${fmt(y(pick(p)))}`).join("");

  const bands: TraceGeometry["bands"] = [];
  for (let i = 0; i < points.length - 1; i++) {
    const a = points[i];
    const b = points[i + 1];
    const mid = (a.gapPct + b.gapPct) / 2;
    if (mid === 0) continue;
    bands.push({
      sign: mid > 0 ? 1 : -1,
      d: `M${fmt(x(a.t))},${fmt(y(a.token))}L${fmt(x(b.t))},${fmt(y(b.token))}L${fmt(x(b.t))},${fmt(y(b.real))}L${fmt(x(a.t))},${fmt(y(a.real))}Z`,
    });
  }

  const closedSpans: TraceGeometry["closedSpans"] = [];
  let start: number | null = null;
  points.forEach((point, i) => {
    if (!point.open && start === null) start = point.t;
    const ends = point.open || i === points.length - 1;
    if (start !== null && ends) {
      const from = x(start);
      closedSpans.push({ x: from, width: Math.max(0, x(point.t) - from) });
      start = null;
    }
  });

  const tail = points[points.length - 1];
  return {
    tokenPath: path((p) => p.token),
    realPath: path((p) => p.real),
    bands,
    closedSpans,
    last: { x: x(tail.t), tokenY: y(tail.token), realY: y(tail.real) },
    min,
    max,
  };
}
