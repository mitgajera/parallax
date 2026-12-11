import { cacheLife } from "next/cache";
import type { SparkPoint } from "@/lib/landing/model";
import { coinGeckoClient } from "@/lib/sources/coingecko/client";

export async function getCoinGeckoSpark(rwaId: string): Promise<SparkPoint[]> {
  "use cache: remote";
  cacheLife({ stale: 300, revalidate: 900, expire: 3600 });
  const chart = await coinGeckoClient().getRwaMarketChart(rwaId, 1, "hourly");
  return chart.tokenized_prices.flatMap(([t, price]) => (price != null && price > 0 ? [{ t, price }] : []));
}
