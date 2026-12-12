import { compactUsd, usd } from "@/components/app/fmt";
import type { Candle, CandleInterval, CandleSection, HolderCountPoint, ReferencePoint, TapeSection } from "@/lib/market-activity/types";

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

export function referenceRuns(points: ReferencePoint[], stepMs = HOUR_MS): ReferenceRun[] {
  const runs: ReferenceRun[] = [];
  let prev: ReferencePoint | null = null;
  for (const point of points) {
    const last = runs.at(-1);
    const contiguous = prev !== null && point.t - prev.t <= stepMs;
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

const ET_PARTS = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric", hourCycle: "h23" });
const UTC_PARTS = new Intl.DateTimeFormat("en-US", { timeZone: "UTC", year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric", hourCycle: "h23" });
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const TICK_MINUTES = [30, 60, 120, 180, 360, 720, 1440, 2880, 10080, 20160, 43200];
const DAY_MINUTES = 1440;

interface Clock {
  day: number;
  minutes: number;
  month: number;
  date: number;
  year: number;
}

export function clockAt(t: number, utc: boolean): Clock {
  const parts = Object.fromEntries((utc ? UTC_PARTS : ET_PARTS).formatToParts(t).map((p) => [p.type, p.value]));
  const year = Number(parts.year);
  const month = Number(parts.month) - 1;
  const date = Number(parts.day);
  return { day: Date.UTC(year, month, date) / 86_400_000, minutes: Number(parts.hour) * 60 + Number(parts.minute), month, date, year };
}

const pad2 = (n: number) => String(n).padStart(2, "0");
const dateLabel = (c: Clock) => `${MONTHS[c.month]} ${c.date}`;
const weekday = (c: Clock) => WEEKDAYS[(((c.day + 4) % 7) + 7) % 7];

export interface TimeTick {
  t: number;
  label: string;
}

export function timeTicks(times: readonly number[], stepMs: number, daily: boolean, maxTicks: number): TimeTick[] {
  if (times.length < 2 || maxTicks < 1) return [];
  const spanMinutes = (times[times.length - 1] - times[0] + stepMs) / 60_000;
  const stepMinutes = TICK_MINUTES.find((m) => m * 60_000 >= stepMs && spanMinutes / m <= maxTicks) ?? TICK_MINUTES[TICK_MINUTES.length - 1];
  const keyOf = (c: Clock) => (stepMinutes < DAY_MINUTES ? Math.floor((c.day * DAY_MINUTES + c.minutes) / stepMinutes) : Math.floor(c.day / (stepMinutes / DAY_MINUTES)));
  const ticks: TimeTick[] = [];
  let prev = clockAt(times[0], daily);
  for (let i = 1; i < times.length; i++) {
    const clock = clockAt(times[i], daily);
    if (keyOf(clock) !== keyOf(prev)) {
      const label = stepMinutes >= DAY_MINUTES ? (daily || spanMinutes > 8 * DAY_MINUTES ? dateLabel(clock) : weekday(clock)) : clock.day !== prev.day ? weekday(clock) : `${pad2(Math.floor(clock.minutes / 60))}:${pad2(clock.minutes % 60)}`;
      ticks.push({ t: times[i], label });
    }
    prev = clock;
  }
  return ticks;
}

export function candleTitle(t: number, daily: boolean): string {
  const c = clockAt(t, daily);
  if (daily) return `${dateLabel(c)}, ${c.year} UTC`;
  return `${weekday(c)} ${dateLabel(c)} ${pad2(Math.floor(c.minutes / 60))}:${pad2(c.minutes % 60)} ET`;
}

export const tradeKey = (trade: { mint: string; id: string }) => `${trade.mint}:${trade.id}`;

export function freshTrades(previous: TapeSection | null, next: TapeSection): ReadonlySet<string> {
  if (!previous || previous.status !== "ok" || next.status !== "ok") return new Set();
  const seen = new Set(previous.trades.map(tradeKey));
  return new Set(next.trades.map(tradeKey).filter((key) => !seen.has(key)));
}

export interface CandleState {
  interval: CandleInterval | null;
  section: CandleSection | null;
  failed: { interval: CandleInterval; at: number } | null;
  stale: boolean;
}

export const EMPTY_CANDLES: CandleState = { interval: null, section: null, failed: null, stale: false };

export function nextCandleState(prev: CandleState, requested: CandleInterval, section: CandleSection | null, at: number): CandleState {
  const keepOld = prev.interval === requested && prev.section?.status === "ok";
  if (section && (section.status === "ok" || !keepOld)) return { interval: requested, section, failed: null, stale: false };
  if (keepOld) return { ...prev, stale: true };
  return { ...prev, failed: { interval: requested, at } };
}
