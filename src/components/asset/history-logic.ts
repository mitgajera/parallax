import { formatPct } from "@/lib/format";
import { ASSET_HISTORY_HOURS, type GapPoint } from "@/lib/queries/asset";

export const HOUR_MS = 60 * 60 * 1000;
export const MINUTE_MS = 60 * 1000;
export const MAX_POINT_GAP_MS = 30 * MINUTE_MS;
export const AXIS_STEP_HOURS = 12;

export interface ShadeRange {
  from: number;
  to: number;
}

export type HistoryRow = { t: number } & Record<string, number | null>;

export interface SeriesStyle {
  stroke: string;
  dash: string | undefined;
}

const SERIES_STYLES: SeriesStyle[] = [
  { stroke: "var(--foreground)", dash: undefined },
  { stroke: "var(--brass)", dash: undefined },
  { stroke: "var(--muted-foreground)", dash: "6 4" },
  { stroke: "var(--foreground)", dash: "2 3" },
  { stroke: "var(--brass)", dash: "6 4" },
  { stroke: "var(--muted-foreground)", dash: "2 3" },
];

export function seriesStyle(index: number): SeriesStyle {
  return SERIES_STYLES[index % SERIES_STYLES.length];
}

function byTime(points: GapPoint[]): GapPoint[] {
  return [...points].sort((a, b) => a.t - b.t);
}

export function sessionShadingRanges(points: GapPoint[], maxGapMs = MAX_POINT_GAP_MS): ShadeRange[] {
  const ranges: ShadeRange[] = [];
  let current: ShadeRange | null = null;
  let previousT: number | null = null;

  for (const point of byTime(points)) {
    if (current && previousT !== null && point.t - previousT > maxGapMs) {
      ranges.push(current);
      current = null;
    }
    if (point.session !== "open") {
      if (current) current.to = point.t;
      else current = { from: point.t, to: point.t };
    } else if (current) {
      current.to = point.t;
      ranges.push(current);
      current = null;
    }
    previousT = point.t;
  }
  if (current) ranges.push(current);
  return ranges;
}

export function pivotHistory(points: GapPoint[], mints: string[]): HistoryRow[] {
  const rows = new Map<number, HistoryRow>();
  for (const point of byTime(points)) {
    if (!mints.includes(point.mint)) continue;
    const t = Math.floor(point.t / MINUTE_MS) * MINUTE_MS;
    let row = rows.get(t);
    if (!row) {
      row = { t } as HistoryRow;
      for (const mint of mints) row[mint] = null;
      rows.set(t, row);
    }
    row[point.mint] = point.gapPct;
  }
  return [...rows.values()];
}

export function chartWindow(points: GapPoint[], now: number): { from: number; to: number; stepHours: number } {
  const earliestAllowed = now - ASSET_HISTORY_HOURS * HOUR_MS;
  const first = points.reduce((min, point) => Math.min(min, point.t), now);
  const span = Math.max(now - first, 30 * MINUTE_MS);
  const from = Math.max(earliestAllowed, now - span * 1.05);
  const hours = (now - from) / HOUR_MS;
  const stepHours = hours <= 6 ? 1 : hours <= 24 ? 3 : hours <= 48 ? 6 : 12;
  return { from, to: now, stepHours };
}

export function hasEnoughHistory(points: GapPoint[]): boolean {
  return new Set(points.map((point) => Math.floor(point.t / MINUTE_MS))).size >= 2;
}

const etHour = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", hour: "numeric", hourCycle: "h23" });

export function axisTicks(from: number, to: number, stepHours = AXIS_STEP_HOURS): number[] {
  let t = Math.ceil(from / HOUR_MS) * HOUR_MS;
  for (let i = 0; i < stepHours && Number(etHour.format(t)) % stepHours !== 0; i++) t += HOUR_MS;
  const ticks: number[] = [];
  for (; t <= to; t += stepHours * HOUR_MS) ticks.push(t);
  return ticks;
}

const etTick = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/New_York",
  weekday: "short",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

export function formatEtTick(t: number): string {
  return etTick.format(t).replace(",", "");
}

export function formatEtStamp(t: number): string {
  return `${formatEtTick(t)} ET`;
}

export function historySummary(points: GapPoint[], issuers: { mint: string; issuerName: string }[], shadedCount: number): string {
  const parts: string[] = [];
  for (const issuer of issuers) {
    const series = byTime(points.filter((point) => point.mint === issuer.mint));
    if (series.length === 0) continue;
    const values = series.map((point) => point.gapPct);
    const latest = values[values.length - 1];
    parts.push(`${issuer.issuerName}: latest ${formatPct(latest)}, range ${formatPct(Math.min(...values))} to ${formatPct(Math.max(...values))}`);
  }
  if (parts.length === 0) return "No gap history recorded yet.";
  const shaded = shadedCount === 0 ? "No closed-session periods in this window." : `${shadedCount} closed or extended-hours ${shadedCount === 1 ? "period is" : "periods are"} shaded as drift.`;
  return `Gap over the last ${ASSET_HISTORY_HOURS} hours. ${parts.join(". ")}. ${shaded}`;
}
