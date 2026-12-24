// Weekdays from pre-market to the end of after-hours (4:00 to 20:15 ET) real share prices
// move. The regular session (9:30 to 16:00 ET), when a gap can be actionable, records every
// minute; pre-market and after-hours, when no gap is ever actionable, every few minutes; and
// overnight and weekends less often still. Skipping runs saves database and function compute.
// Holidays and half days follow the clock: that costs compute but never hides a live market.
export const OFF_HOURS_EVERY_MINUTES = 15;
export const EXTENDED_HOURS_EVERY_MINUTES = 5;
const EARLY_TOLERANCE_MS = 5_000;

const BUSY_START_MINUTE = 4 * 60;
const BUSY_END_MINUTE = 20 * 60 + 15;
const REGULAR_START_MINUTE = 9 * 60 + 30;
const REGULAR_END_MINUTE = 16 * 60;

const etParts = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/New_York",
  weekday: "short",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

function etMinute(now: number): number | null {
  const parts = Object.fromEntries(etParts.formatToParts(new Date(now)).map((part) => [part.type, part.value]));
  if (parts.weekday === "Sat" || parts.weekday === "Sun") return null;
  return Number(parts.hour) * 60 + Number(parts.minute);
}

export function isBusyWindow(now: number): boolean {
  const minute = etMinute(now);
  return minute !== null && minute >= BUSY_START_MINUTE && minute < BUSY_END_MINUTE;
}

export function sampleEveryMinutes(now: number): number {
  const minute = etMinute(now);
  if (minute === null || minute < BUSY_START_MINUTE || minute >= BUSY_END_MINUTE) return OFF_HOURS_EVERY_MINUTES;
  return minute >= REGULAR_START_MINUTE && minute < REGULAR_END_MINUTE ? 1 : EXTENDED_HOURS_EVERY_MINUTES;
}

// The scheduler fires late by up to a minute, so any call from a few seconds before the
// slot to the end of the slot minute counts as that slot. Its top-of-hour call is often later
// still, so a call up to LATE_CALL_MINUTES after the slot may run it if nothing recorded it yet.
export const LATE_CALL_MINUTES = 2;

export type SlotDecision = { kind: "run" } | { kind: "skip" } | { kind: "late"; slotStart: number };

export function slotDecision(now: number, offsetMinutes = 0): SlotDecision {
  const every = sampleEveryMinutes(now);
  if (every === 1) return { kind: "run" };
  const slot = Math.floor((now + EARLY_TOLERANCE_MS) / 60_000);
  const into = (((slot - offsetMinutes) % every) + every) % every;
  if (into === 0) return { kind: "run" };
  if (into <= LATE_CALL_MINUTES) return { kind: "late", slotStart: (slot - into) * 60_000 };
  return { kind: "skip" };
}

export function lateRunDue(slotStart: number, lastRunAt: number | null | undefined): boolean {
  return lastRunAt == null || lastRunAt < slotStart - EARLY_TOLERANCE_MS;
}

export function shouldRunNow(now: number, offsetMinutes = 0): boolean {
  return slotDecision(now, offsetMinutes).kind === "run";
}
