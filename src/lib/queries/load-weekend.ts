import { sql } from "@/lib/db/client";
import { getWeekendSignal, type WeekendSignalData } from "@/lib/queries/weekend";

export type WeekendLoad = ({ status: "ok" } & WeekendSignalData) | { status: "error"; now: number };

export async function loadWeekendSignal(): Promise<WeekendLoad> {
  const now = Date.now();
  try {
    return { status: "ok", ...(await getWeekendSignal(sql(), now)) };
  } catch {
    return { status: "error", now };
  }
}
