import type { SessionState } from "@/lib/domain/types";
import { addDays, nyWallTime, nyWallToEpoch, parseHhMm, weekdayOf } from "./ny-time";

const DAILY_CLOSE = parseHhMm("17:00");
const DAILY_OPEN = parseHhMm("18:00");
const SUNDAY = 0;
const FRIDAY = 5;
const SATURDAY = 6;

const OPEN_WEEKDAYS = new Set([0, 1, 2, 3, 4]);
const CLOSE_WEEKDAYS = new Set([1, 2, 3, 4, 5]);

function nextEventAfter(now: number, startDate: string, weekdays: Set<number>, minuteOfDay: number): number {
  let date = startDate;
  for (let i = 0; i < 8; i++) {
    if (weekdays.has(weekdayOf(date))) {
      const at = nyWallToEpoch(date, minuteOfDay);
      if (at > now) return at;
    }
    date = addDays(date, 1);
  }
  throw new RangeError(`No session event found within a week of ${startDate}`);
}

export function commoditySession(now: number): SessionState {
  const { date, weekday, minuteOfDay } = nyWallTime(now);
  const nextOpenAt = nextEventAfter(now, date, OPEN_WEEKDAYS, DAILY_OPEN);
  const base = { isHalfDay: false, nextOpenAt, asOf: now };

  const isWeekend =
    weekday === SATURDAY ||
    (weekday === SUNDAY && minuteOfDay < DAILY_OPEN) ||
    (weekday === FRIDAY && minuteOfDay >= DAILY_CLOSE);
  if (isWeekend) {
    return { ...base, session: "closed", closedReason: "weekend", nextCloseAt: null };
  }
  if (minuteOfDay >= DAILY_CLOSE && minuteOfDay < DAILY_OPEN) {
    return { ...base, session: "closed", closedReason: "daily_break", nextCloseAt: null };
  }
  return {
    ...base,
    session: "open",
    closedReason: null,
    nextCloseAt: nextEventAfter(now, date, CLOSE_WEEKDAYS, DAILY_CLOSE),
  };
}
