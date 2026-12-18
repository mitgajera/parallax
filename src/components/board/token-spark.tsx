import type { TokenSeries } from "@/lib/queries/token-series";

const W = 92;
const H = 26;

function runs(series: TokenSeries): { i: number; p: number }[][] {
  const out: { i: number; p: number }[][] = [];
  let run: { i: number; p: number }[] = [];
  series.p.forEach((p, i) => {
    if (p === null) {
      if (run.length) out.push(run);
      run = [];
    } else run.push({ i, p });
  });
  if (run.length) out.push(run);
  return out;
}

export function TokenSpark({ series }: { series: TokenSeries | undefined }) {
  const values = series?.p.filter((p): p is number => p !== null) ?? [];
  if (!series || values.length < 3) return <span className="nospark">No history yet</span>;
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = max - min || 1;
  const last = Math.max(1, series.p.length - 1);
  const x = (i: number) => (i / last) * W;
  const y = (p: number) => H - 2 - ((p - min) / span) * (H - 4);
  const tone = series.change === null ? "flat" : series.change >= 0 ? "up" : "down";
  const parts = runs(series);
  const end = parts[parts.length - 1][parts[parts.length - 1].length - 1];
  return (
    <span className="t24">
      <svg className={`spark t24s ${tone}`} viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" aria-hidden>
        {parts.slice(1).map((run, k) => {
          const from = parts[k][parts[k].length - 1];
          return <line key={run[0].i} className="bridge" x1={x(from.i).toFixed(1)} y1={y(from.p).toFixed(1)} x2={x(run[0].i).toFixed(1)} y2={y(run[0].p).toFixed(1)} />;
        })}
        {parts.map((run) =>
          run.length === 1 ? (
            <circle key={run[0].i} cx={x(run[0].i).toFixed(1)} cy={y(run[0].p).toFixed(1)} r={1} />
          ) : (
            <path key={run[0].i} d={run.map((pt, k) => `${k ? "L" : "M"}${x(pt.i).toFixed(1)} ${y(pt.p).toFixed(1)}`).join(" ")} pathLength={1} />
          ),
        )}
        <circle className="end" cx={x(end.i).toFixed(1)} cy={y(end.p).toFixed(1)} r={2.2} />
      </svg>
      <em className={`mono ${tone}`}>
        {series.change === null ? "–" : `${series.change >= 0 ? "▲ +" : "▼ "}${series.change.toFixed(2)}%`}
      </em>
    </span>
  );
}
