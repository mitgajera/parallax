import { sql } from "@/lib/db/client";
import { getWeekendSignal, type WeekendSignalData } from "@/lib/queries/weekend";
import { sharedWeekendSignal } from "@/lib/queries/shared-reads";

export type WeekendLoad = ({ status: "ok" } & WeekendSignalData) | { status: "error"; now: number };

// A shared copy made before a close or an open would show the wrong phase, so read fresh then.
export function crossedBoundary(data: WeekendSignalData, now: number): boolean {
  if (data.nextClosure && data.nextClosure.closeAt <= now) return true;
  return data.weekends.some((weekend) => weekend.phase === "live" && weekend.closure.openAt <= now);
}

export async function loadWeekendSignal(): Promise<WeekendLoad> {
  try {
    const shared = await sharedWeekendSignal();
    const now = Date.now();
    return { status: "ok", ...(crossedBoundary(shared, now) ? await getWeekendSignal(sql(), now) : shared) };
  } catch {
    return { status: "error", now: Date.now() };
  }
}
