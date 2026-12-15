// Weekdays from pre-market to the end of after-hours (4:00 to 20:15 ET) real share prices
// move, so the recorder runs every minute. Overnight and on weekends it samples every few
// minutes. Skipping
// the other runs lets the database suspend between them, which keeps it inside the free
// compute allowance. Holidays and half days still run every minute: that costs compute
// but never hides a live market.
export const OFF_HOURS_EVERY_MINUTES = 15;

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
  // Rounded, not floored: a cron call landing a second before the slot still counts.
  return Math.round(now / 60_000) % OFF_HOURS_EVERY_MINUTES === offsetMinutes;
}
