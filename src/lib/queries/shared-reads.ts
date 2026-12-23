import { cacheLife } from "next/cache";
import { sql } from "@/lib/db/client";
import { getHourlyGapSeries } from "@/lib/queries/gap-series";
import { getStockRegistryRows } from "@/lib/queries/stock-registry";
import { getTokenSeries } from "@/lib/queries/token-series";
import { getWeekendSignal } from "@/lib/queries/weekend";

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
  cacheLife({ stale: 30, revalidate: 120, expire: 600 });
  return getWeekendSignal(sql(), Date.now());
}

export async function sharedStockRegistry() {
  "use cache: remote";
  cacheLife({ stale: 300, revalidate: 3600, expire: 86400 });
  return getStockRegistryRows(sql());
}
