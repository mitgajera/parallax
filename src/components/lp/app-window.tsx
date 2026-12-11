import { sparkChangePct, type SparkPoint } from "@/lib/landing/model";
import { formatCompactUsd, formatDuration, formatPct, formatUsd } from "@/lib/format";
import type { LandingData } from "@/lib/queries/load-landing";
import { AppWindowView, type WindowKpi, type WindowRowView } from "./app-window-view";
import "./app-window.css";

const SPARK_W = 84;
const SPARK_H = 22;
const SPARK_POINTS = 25;

function sparkPath(points: readonly SparkPoint[]): string | null {
  const prices = points.slice(-SPARK_POINTS).map((point) => point.price);
  if (prices.length < 2) return null;
  const lo = Math.min(...prices);
  const span = Math.max(...prices) - lo || 1;
  return prices
    .map((price, index) => {
      const x = ((index / (prices.length - 1)) * SPARK_W).toFixed(1);
      const y = (2 + (1 - (price - lo) / span) * (SPARK_H - 4)).toFixed(1);
      return `${index ? "L" : "M"}${x},${y}`;
    })
    .join("");
}

export function AppWindow({ data }: { data: LandingData }) {
  const rows: WindowRowView[] = data.rows.map((row) => ({
    key: row.rwaId,
    href: `/asset/${encodeURIComponent(row.rwaId)}`,
    ticker: row.ticker,
    name: row.name,
    image: row.image,
    kind: row.assetClass,
    big: Math.abs(row.gapPct) >= 1,
    real: formatUsd(row.realPrice),
    token: formatUsd(row.tokenPrice),
    gapPct: row.gapPct,
    bps: Math.round(row.gapPct * 100),
    spark: sparkPath(row.spark),
    sparkChange: sparkChangePct(row.spark),
    liquidity: formatCompactUsd(row.liquidityUsd),
    issuers: row.issuers,
  }));

  const kpis: WindowKpi[] = [{ label: "Tradable gaps now", value: String(data.rows.filter((row) => row.tradable).length) }];
  const widest = data.rows.reduce<(typeof data.rows)[number] | null>(
    (best, row) => (best === null || Math.abs(row.gapPct) > Math.abs(best.gapPct) ? row : best),
    null,
  );
  if (widest) kpis.push({ label: `Largest drift · ${widest.ticker}`, value: formatPct(widest.gapPct), direction: widest.gapPct >= 0 ? "up" : "down" });
  const hit = data.weekend?.directionHitPct;
  if (hit !== null && hit !== undefined) kpis.push({ label: "Weekend Signal hit rate", value: `${Math.round(hit)}%` });

  return (
    <div className="wrap">
      <AppWindowView rows={rows} kpis={kpis} companies={data.companies} closedText={`NYSE closed · ${formatDuration(data.market.nextOpenAt - data.now)}`} />
    </div>
  );
}
