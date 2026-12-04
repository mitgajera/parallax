import { gapPosition } from "@/components/gap-bar";

export const TICK_STEP_PCT = 0.25;
export const FULL_SCALE_PCT = 10;
export const LABELLED_PCT: readonly number[] = [1, 2, 5];
export const NOISE_BAND_PCT = 0.1;

export type GaugeSize = "lg" | "sm";

export interface GaugeGeometry {
  width: number;
  height: number;
  inset: number;
  patchTop: number;
  patchHeight: number;
  halfSpan: number;
  tickerSize: number;
  markerSize: number;
  scaleTop: number;
  minorTick: number;
  midTick: number;
  majorTick: number;
  labelSize: number;
  labelY: number;
  minTickSpacing: number;
}

export const GAUGE_GEOMETRY: Record<GaugeSize, GaugeGeometry> = {
  lg: {
    width: 640,
    height: 160,
    inset: 8,
    patchTop: 4,
    patchHeight: 100,
    halfSpan: 250,
    tickerSize: 44,
    markerSize: 14,
    scaleTop: 110,
    minorTick: 6,
    midTick: 10,
    majorTick: 14,
    labelSize: 16,
    labelY: 148,
    minTickSpacing: 5,
  },
  sm: {
    width: 320,
    height: 86,
    inset: 4,
    patchTop: 2,
    patchHeight: 50,
    halfSpan: 120,
    tickerSize: 22,
    markerSize: 9,
    scaleTop: 56,
    minorTick: 3,
    midTick: 5,
    majorTick: 8,
    labelSize: 11,
    labelY: 80,
    minTickSpacing: 3,
  },
};

export type TickKind = "centre" | "major" | "mid" | "minor";

export interface ScaleTick {
  pct: number;
  x: number;
  kind: TickKind;
  label: string | null;
}

// Rounded so server and client serialize identical SVG attributes (avoids hydration mismatches).
export function svgCoord(value: number): number {
  return Math.round(value * 100) / 100;
}

export function gapToX(gapPct: number, centreX: number, halfSpan: number): number {
  return svgCoord(centreX + gapPosition(gapPct) * halfSpan);
}

export function ghostOffset(gapPct: number | null, halfSpan: number): number {
  if (gapPct === null || !Number.isFinite(gapPct) || Math.abs(gapPct) < NOISE_BAND_PCT) return 0;
  return svgCoord(gapPosition(gapPct) * halfSpan);
}

export function scaleLabel(pct: number): string {
  if (pct === 0) return "0";
  return `${pct > 0 ? "+" : "−"}${Math.abs(pct)}%`;
}

function tickKind(pct: number): TickKind {
  const magnitude = Math.abs(pct);
  if (magnitude === 0) return "centre";
  if (LABELLED_PCT.includes(magnitude)) return "major";
  return Number.isInteger(magnitude) ? "mid" : "minor";
}

function isAnchor(pct: number): boolean {
  const magnitude = Math.abs(pct);
  return magnitude === 0 || magnitude === FULL_SCALE_PCT || LABELLED_PCT.includes(magnitude);
}

export function scaleTicks(centreX: number, halfSpan: number, minSpacing: number): ScaleTick[] {
  const steps = Math.round(FULL_SCALE_PCT / TICK_STEP_PCT);
  const offsets = Array.from({ length: steps + 1 }, (_, i) => ({ pct: i * TICK_STEP_PCT, dx: gapPosition(i * TICK_STEP_PCT) * halfSpan }));
  const anchors = offsets.filter((tick) => isAnchor(tick.pct));

  const kept: typeof offsets = [];
  for (const tick of offsets) {
    if (!isAnchor(tick.pct)) {
      if (anchors.some((anchor) => Math.abs(anchor.dx - tick.dx) < minSpacing)) continue;
      const previous = kept.at(-1);
      if (previous && tick.dx - previous.dx < minSpacing) continue;
    }
    kept.push(tick);
  }

  const toTick = (pct: number, dx: number): ScaleTick => {
    const kind = tickKind(pct);
    return { pct, x: svgCoord(centreX + dx), kind, label: kind === "major" || kind === "centre" ? scaleLabel(pct) : null };
  };
  const positive = kept.filter((tick) => tick.pct > 0);
  return [
    ...positive.toReversed().map((tick) => toTick(-tick.pct, -tick.dx)),
    toTick(0, 0),
    ...positive.map((tick) => toTick(tick.pct, tick.dx)),
  ];
}
