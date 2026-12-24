import { cacheLife } from "next/cache";
import { sql } from "@/lib/db/client";
import { getHourlyGapSeries } from "@/lib/queries/gap-series";
import { getStockRegistryRows } from "@/lib/queries/stock-registry";
import { getTokenSeries } from "@/lib/queries/token-series";
import { getTokenTrace, TRACE_HOURS, type TraceToken } from "@/lib/queries/trace";
import { getWeekendSignal } from "@/lib/queries/weekend";
import { weekendRevalidateSeconds } from "@/lib/queries/weekend-cache";

// One shared copy per window, whoever asks, so database egress stays flat as traffic grows.
// A read that throws is not cached, and Next keeps serving the last good copy meanwhile.

export async function sharedGapSeries() {
  "use cache: remote";
  cacheLife({ stale: 60, revalidate: 300, expire: 3600 });
  return getHourlyGapSeries(sql(), Date.now());
}

export async function sharedTokenSeries() {
  "use cache: remote";
  cacheLife({ stale: 60, revalidate: 300, expire: 3600 });
  return getTokenSeries(sql(), null, Date.now());
}

export async function sharedWeekendSignal() {
  "use cache: remote";
  const now = Date.now();
  const data = await getWeekendSignal(sql(), now);
  const revalidate = weekendRevalidateSeconds(data, now);
  cacheLife({ stale: 30, revalidate, expire: revalidate * 3 });
  return data;
}

export async function sharedStockRegistry() {
  "use cache: remote";
  cacheLife({ stale: 300, revalidate: 3600, expire: 86400 });
  return getStockRegistryRows(sql());
}

// Expires fast: the home hero draws this chart under the live gap figure, so it must not lag far behind.
export async function sharedTokenTrace(token: TraceToken, hours = TRACE_HOURS) {
  "use cache: remote";
  cacheLife({ stale: 30, revalidate: 60, expire: 120 });
  return getTokenTrace(sql(), Date.now(), token, hours);
}
