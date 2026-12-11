const ET_PARTS = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/New_York",
  weekday: "short",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

export const WEEK_DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"] as const;

export interface EtClock {
  day: number;
  hour: number;
  minute: number;
  label: string;
}

export function etClock(ms: number): EtClock {
  const parts = ET_PARTS.formatToParts(ms);
  const get = (type: Intl.DateTimeFormatPartTypes) => parts.find((part) => part.type === type)?.value ?? "";
  const weekday = get("weekday");
  const hour = Number(get("hour")) % 24;
  const minute = Number(get("minute"));
  const day = Math.max(0, WEEK_DAYS.indexOf(weekday as (typeof WEEK_DAYS)[number]));
  return { day, hour, minute, label: `${weekday} ${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")} ET` };
}
