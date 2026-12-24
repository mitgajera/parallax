import type { WeekendSignalData } from "@/lib/queries/weekend";

export const WEEKEND_ACTIVE_REVALIDATE_SECONDS = 120;
export const WEEKEND_QUIET_REVALIDATE_SECONDS = 1800;

// Between weekends nothing changes until the next close, so a shared copy can live longer,
// but never past that close: a copy made before it would show the wrong phase.
export function weekendRevalidateSeconds(data: WeekendSignalData, now: number): number {
  if (data.weekends.some((weekend) => weekend.phase !== "scored")) return WEEKEND_ACTIVE_REVALIDATE_SECONDS;
  const untilClose = data.nextClosure ? Math.floor((data.nextClosure.closeAt - now) / 1000) : WEEKEND_QUIET_REVALIDATE_SECONDS;
  return Math.max(WEEKEND_ACTIVE_REVALIDATE_SECONDS, Math.min(WEEKEND_QUIET_REVALIDATE_SECONDS, untilClose));
}
