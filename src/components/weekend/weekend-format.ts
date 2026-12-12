import type { MarketClosure } from "@/lib/session/us-equity";
import type { ExcludedReason, WeekendRow } from "@/lib/weekend/model";

const NY_DAY = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", weekday: "short", month: "short", day: "numeric" });
const NY_TIME = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });

export function formatNyDay(timestamp: number): string {
  return NY_DAY.format(timestamp);
}

export function formatClosureRange(closure: MarketClosure): string {
  return `${formatNyDay(closure.closeAt)} close to ${formatNyDay(closure.openAt)} open`;
}

export function formatClosureWindow(closure: MarketClosure): string {
  return `${formatNyDay(closure.closeAt)} ${NY_TIME.format(closure.closeAt)} ET to ${formatNyDay(closure.openAt)} ${NY_TIME.format(closure.openAt)} ET`;
}

export function formatPoints(value: number | null, digits = 2): string {
  if (value === null || !Number.isFinite(value)) return "n/a";
  return `${value.toFixed(digits)} pts`;
}

const EXCLUDED_LABELS: Record<ExcludedReason, [string, string]> = {
  no_weekend_trading: ["token did not trade over the weekend", "tokens did not trade over the weekend"],
  implausible_move: ["implausible token move", "implausible token moves"],
  no_close: ["missing Friday close", "missing Friday closes"],
  close_mismatch: ["Friday close disagreed between sources", "Friday closes disagreed between sources"],
  not_committed: ["asset was not in the onchain forecast", "assets were not in the onchain forecast"],
};

const EXCLUDED_ORDER: ExcludedReason[] = ["no_weekend_trading", "implausible_move", "no_close", "close_mismatch", "not_committed"];

export function excludedSummary(rows: WeekendRow[], lead = "Not scored"): string | null {
  const counts = new Map<ExcludedReason, number>();
  for (const row of rows) if (row.status === "excluded") counts.set(row.reason, (counts.get(row.reason) ?? 0) + 1);
  const parts = EXCLUDED_ORDER.filter((reason) => counts.has(reason)).map((reason) => {
    const count = counts.get(reason)!;
    return `${count} ${EXCLUDED_LABELS[reason][count === 1 ? 0 : 1]}`;
  });
  return parts.length === 0 ? null : `${lead}: ${parts.join(", ")}.`;
}

export function symmetricAxis(values: number[], floor = 1): { domain: [number, number]; ticks: number[] } {
  const max = values.reduce((acc, value) => Math.max(acc, Math.abs(value)), floor);
  const step = max <= 2 ? 0.5 : max <= 5 ? 1 : max <= 10 ? 2.5 : 5;
  const bound = Math.ceil(max / step) * step;
  const ticks: number[] = [];
  for (let tick = -bound; tick <= bound + 1e-9; tick += step) ticks.push(Number(tick.toFixed(2)));
  return { domain: [-bound, bound], ticks };
}

export function scatterAxis(values: number[]): { domain: [number, number]; ticks: number[] } {
  const full = symmetricAxis(values);
  if (values.length < 10) return full;
  const sorted = values.map(Math.abs).sort((a, b) => a - b);
  const trimmed = symmetricAxis([sorted[Math.floor(0.95 * (sorted.length - 1))] * 1.2]);
  return trimmed.domain[1] < full.domain[1] ? trimmed : full;
}
