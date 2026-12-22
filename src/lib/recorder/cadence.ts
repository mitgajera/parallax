// Weekdays from pre-market to the end of after-hours (4:00 to 20:15 ET) real share prices
// move, so the recorder runs every minute. Overnight and on weekends it samples every few
// minutes. Skipping
// the other runs lets the database suspend between them, which keeps it inside the free
// compute allowance. Holidays and half days still run every minute: that costs compute
// but never hides a live market.
export const OFF_HOURS_EVERY_MINUTES = 15;
const EARLY_TOLERANCE_MS = 5_000;

const BUSY_START_MINUTE = 4 * 60;
const BUSY_END_MINUTE = 20 * 60 + 15;

const etParts = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/New_York",
  weekday: "short",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

export function isBusyWindow(now: number): boolean {
  const parts = Object.fromEntries(etParts.formatToParts(new Date(now)).map((part) => [part.type, part.value]));
  if (parts.weekday === "Sat" || parts.weekday === "Sun") return false;
  const minute = Number(parts.hour) * 60 + Number(parts.minute);
  return minute >= BUSY_START_MINUTE && minute < BUSY_END_MINUTE;
}

export function shouldRunNow(now: number, offsetMinutes = 0): boolean {
  if (isBusyWindow(now)) return true;
  // The scheduler fires late by up to a minute, so any call from a few seconds before the
  // slot to the end of the slot minute counts as that slot.
  const slot = Math.floor((now + EARLY_TOLERANCE_MS) / 60_000);
  return slot % OFF_HOURS_EVERY_MINUTES === offsetMinutes;
}
