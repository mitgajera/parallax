import type { RwaMarketChart } from "./client";

export interface PricePoint {
  t: number;
  price: number;
}

export function marketChartToSeries(chart: RwaMarketChart): PricePoint[] {
  const points: PricePoint[] = [];
  for (const [t, price] of chart.tokenized_prices) {
    if (Number.isFinite(t) && typeof price === "number" && Number.isFinite(price) && price > 0) points.push({ t, price });
  }
  return points.sort((a, b) => a.t - b.t);
}
