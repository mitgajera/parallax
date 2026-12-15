import { isBusyWindow, OFF_HOURS_EVERY_MINUTES } from "@/lib/recorder/cadence";

export const STALE_AFTER_MS = 10 * 60 * 1000;
const OFF_HOURS_STALE_AFTER_MS = (OFF_HOURS_EVERY_MINUTES + 10) * 60 * 1000;

const etTime = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", hour: "numeric", minute: "2-digit" });
const etDay = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", month: "short", day: "numeric" });

export function staleLabel(dataAt: number | null, now: number): string | null {
  const limit = isBusyWindow(now) ? STALE_AFTER_MS : OFF_HOURS_STALE_AFTER_MS;
  if (dataAt === null || now - dataAt <= limit) return null;
  const sameDay = etDay.format(dataAt) === etDay.format(now);
  const when = sameDay ? `${etTime.format(dataAt)} ET` : `${etDay.format(dataAt)}, ${etTime.format(dataAt)} ET`;
  return `Live prices paused · showing prices from ${when}`;
}

export function StaleNotice({ dataAt, now, className = "stale-note" }: { dataAt: number | null; now: number; className?: string }) {
  const label = staleLabel(dataAt, now);
  if (!label) return null;
  return (
    <p className={className} role="status">
      <span className="stale-dot" aria-hidden />
      {label}
    </p>
  );
}
