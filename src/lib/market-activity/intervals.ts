import type { CandleInterval } from "./types";

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;

export interface IntervalSpec {
  id: CandleInterval;
  timeframe: "minute" | "hour" | "day";
  aggregate: number;
  stepMs: number;
  limit: number;
  ttlMs: number;
  daily: boolean;
}

export const CANDLE_INTERVALS: readonly IntervalSpec[] = [
  { id: "5m", timeframe: "minute", aggregate: 5, stepMs: 5 * MINUTE_MS, limit: 96, ttlMs: 60_000, daily: false },
  { id: "15m", timeframe: "minute", aggregate: 15, stepMs: 15 * MINUTE_MS, limit: 96, ttlMs: 2 * MINUTE_MS, daily: false },
  { id: "1h", timeframe: "hour", aggregate: 1, stepMs: HOUR_MS, limit: 72, ttlMs: 5 * MINUTE_MS, daily: false },
  { id: "4h", timeframe: "hour", aggregate: 4, stepMs: 4 * HOUR_MS, limit: 84, ttlMs: 15 * MINUTE_MS, daily: false },
  { id: "1d", timeframe: "day", aggregate: 1, stepMs: 24 * HOUR_MS, limit: 90, ttlMs: 60 * MINUTE_MS, daily: true },
];

export const DEFAULT_INTERVAL: CandleInterval = "1h";

export function intervalSpec(id: string | null | undefined): IntervalSpec | null {
  return CANDLE_INTERVALS.find((spec) => spec.id === id) ?? null;
}

export function windowLabel(spec: IntervalSpec): string {
  const hours = (spec.stepMs * spec.limit) / HOUR_MS;
  if (hours < 48) return `${hours}h`;
  const days = hours / 24;
  return days >= 60 ? `${Math.round(days / 30)} months` : days % 7 === 0 ? `${days / 7} weeks` : `${days} days`;
}
