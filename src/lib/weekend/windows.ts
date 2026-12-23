import type { MarketClosure } from "@/lib/session/us-equity";
import { lockAtFor } from "@/lib/weekend/commit";

export const MAX_WEEKENDS = 8;
export const CLOSE_WINDOW_MS = 35 * 60 * 1000;
export const LATEST_WINDOW_MS = 90 * 60 * 1000;
export const OPEN_QUOTE_WINDOW_MS = 7 * 60 * 60 * 1000;
export const CLOSE_QUOTE_WINDOW_MS = 3 * 60 * 60 * 1000;

export interface TimeWindow {
  start: number;
  end: number;
}

// Every span of snapshots the weekend page reads for one closure, so retention can keep exactly these.
export function weekendSnapshotWindows(closure: MarketClosure): TimeWindow[] {
  const lockAt = lockAtFor(closure);
  return [
    { start: closure.closeAt - CLOSE_WINDOW_MS, end: closure.closeAt + Math.max(CLOSE_WINDOW_MS, CLOSE_QUOTE_WINDOW_MS) },
    { start: lockAt - LATEST_WINDOW_MS, end: lockAt },
    { start: closure.openAt, end: closure.openAt + OPEN_QUOTE_WINDOW_MS },
  ];
}
