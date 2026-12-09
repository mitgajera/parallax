import type { MarketHoliday, SessionState } from "@/lib/domain/types";
import { addDays, nyWallTime, nyWallToEpoch, parseHhMm, weekdayOf } from "./ny-time";

const PRE_START = parseHhMm("04:00");
const REGULAR_OPEN = parseHhMm("09:30");
const REGULAR_CLOSE = parseHhMm("16:00");
const POST_END = parseHhMm("20:00");
const HALF_DAY_POST_END = parseHhMm("17:00");
const MAX_DAYS_TO_SCAN = 30;

interface TradingDay {
  isHalfDay: boolean;
  preStartAt: number;
  openAt: number;
  closeAt: number;
  postEndAt: number;
}

function isWeekend(weekday: number): boolean {
  return weekday === 0 || weekday === 6;
}

function holidayIndex(holidays: MarketHoliday[]): Map<string, MarketHoliday> {
  const index = new Map<string, MarketHoliday>();
  for (const holiday of holidays) {
    if (!index.has(holiday.date)) index.set(holiday.date, holiday);
  }
  return index;
}

function tradingDay(date: string, weekday: number, holidays: Map<string, MarketHoliday>): TradingDay | null {
  if (isWeekend(weekday)) return null;
  const holiday = holidays.get(date);
  if (holiday && holiday.tradingHours === null) return null;
  if (holiday && holiday.tradingHours) {
    const open = parseHhMm(holiday.tradingHours.open);
    const close = parseHhMm(holiday.tradingHours.close);
    if (!(PRE_START <= open && open < close && close <= HALF_DAY_POST_END)) {
      throw new RangeError(`Invalid half-day hours for ${date}`);
    }
    return {
      isHalfDay: true,
      preStartAt: nyWallToEpoch(date, PRE_START),
      openAt: nyWallToEpoch(date, open),
      closeAt: nyWallToEpoch(date, close),
      postEndAt: nyWallToEpoch(date, HALF_DAY_POST_END),
    };
  }
  return {
    isHalfDay: false,
    preStartAt: nyWallToEpoch(date, PRE_START),
    openAt: nyWallToEpoch(date, REGULAR_OPEN),
    closeAt: nyWallToEpoch(date, REGULAR_CLOSE),
    postEndAt: nyWallToEpoch(date, POST_END),
  };
}

function nextOpenAfter(now: number, startDate: string, holidays: Map<string, MarketHoliday>): number {
  let date = startDate;
  for (let i = 0; i < MAX_DAYS_TO_SCAN; i++) {
    const day = tradingDay(date, weekdayOf(date), holidays);
    if (day && day.openAt > now) return day.openAt;
    date = addDays(date, 1);
  }
  throw new RangeError(`No trading day found within ${MAX_DAYS_TO_SCAN} days of ${startDate}`);
}

export interface MarketClosure {
  closeAt: number;
  openAt: number;
  closeDate: string;
  openDate: string;
}

export function weekendClosures(fromDate: string, toDate: string, holidays: MarketHoliday[]): MarketClosure[] {
  const index = holidayIndex(holidays);
  const closures: MarketClosure[] = [];
  let previous: { date: string; day: TradingDay } | null = null;
  let spansWeekend = false;
  for (let date = fromDate; date <= addDays(toDate, MAX_DAYS_TO_SCAN); date = addDays(date, 1)) {
    const weekday = weekdayOf(date);
    const day = tradingDay(date, weekday, index);
    if (!day) {
      if (isWeekend(weekday)) spansWeekend = true;
      continue;
    }
    if (previous && spansWeekend && previous.date <= toDate) {
      closures.push({ closeAt: previous.day.closeAt, openAt: day.openAt, closeDate: previous.date, openDate: date });
    }
    if (previous && previous.date > toDate) break;
    previous = { date, day };
    spansWeekend = false;
  }
  return closures;
}

export function usEquitySession(now: number, holidays: MarketHoliday[]): SessionState {
  const wall = nyWallTime(now);
  const index = holidayIndex(holidays);
  const nextOpenAt = nextOpenAfter(now, wall.date, index);
  const base = { nextOpenAt, asOf: now };

  if (isWeekend(wall.weekday)) {
    return { ...base, session: "closed", closedReason: "weekend", isHalfDay: false, nextCloseAt: null };
  }

  const day = tradingDay(wall.date, wall.weekday, index);
  if (!day) {
    return { ...base, session: "closed", closedReason: "holiday", isHalfDay: false, nextCloseAt: null };
  }

  const { isHalfDay } = day;
  if (now >= day.openAt && now < day.closeAt) {
    return { ...base, session: "open", closedReason: null, isHalfDay, nextCloseAt: day.closeAt };
  }
  if (now >= day.preStartAt && now < day.openAt) {
    return { ...base, session: "pre", closedReason: null, isHalfDay, nextCloseAt: null };
  }
  if (now >= day.closeAt && now < day.postEndAt) {
    return { ...base, session: "post", closedReason: null, isHalfDay, nextCloseAt: null };
  }
  return { ...base, session: "closed", closedReason: "overnight", isHalfDay, nextCloseAt: null };
}
