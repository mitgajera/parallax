"use client";

import { useEffect, useId, useState } from "react";
import { formatPct } from "@/lib/format";
import { type SparkPoint, sparkGeometry } from "@/lib/gap-sparkline";
import { cn } from "@/lib/utils";

const WIDTH = 320;
const HEIGHT = 96;

type Load = { mint: string } & ({ status: "loading" } | { status: "error" } | { status: "ok"; points: SparkPoint[] });

const TIME = new Intl.DateTimeFormat("en-US", { weekday: "short", hour: "numeric", minute: "2-digit", timeZone: "America/New_York" });

export function GapSparkline({ mint, label }: { mint: string; label: string }) {
  const [load, setLoad] = useState<Load>({ mint, status: "loading" });
  const [hover, setHover] = useState<number | null>(null);
  const gradientId = useId();

  useEffect(() => {
    const controller = new AbortController();
    fetch(`/api/gap-history/${encodeURIComponent(mint)}`, { signal: controller.signal })
      .then((response) => (response.ok ? response.json() : Promise.reject(new Error(String(response.status)))))
      .then((body: { points: SparkPoint[] }) => setLoad({ mint, status: "ok", points: body.points }))
      .catch(() => {
        if (!controller.signal.aborted) setLoad({ mint, status: "error" });
      });
    return () => controller.abort();
  }, [mint]);

  const current = load.mint === mint ? load : ({ mint, status: "loading" } as const);
  if (current.status === "loading") return <div aria-hidden className="shimmer h-[124px] rounded-xl" />;
  if (current.status === "error") return <p className="flex h-[124px] items-center justify-center rounded-xl bg-muted text-xs text-muted-foreground">History is unavailable right now.</p>;

  const geometry = sparkGeometry(current.points, WIDTH, HEIGHT);
  if (!geometry) return <p className="flex h-[124px] items-center justify-center rounded-xl bg-muted text-xs text-muted-foreground">Not enough history yet.</p>;

  const points = current.points;
  const last = points[points.length - 1];
  const focus = hover === null ? last : points[hover];
  const t0 = points[0].t;
  const tSpan = last.t - t0 || 1;
  const xOf = (t: number) => 4 + ((t - t0) / tSpan) * (WIDTH - 8);
  const yOf = (v: number) => 4 + ((geometry.max - v) / (geometry.max - geometry.min || 1)) * (HEIGHT - 8);

  const onMove = (event: React.PointerEvent<SVGSVGElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    const t = t0 + ((event.clientX - box.left) / box.width) * tSpan;
    let best = 0;
    for (let i = 1; i < points.length; i++) if (Math.abs(points[i].t - t) < Math.abs(points[best].t - t)) best = i;
    setHover(best);
  };

  return (
    <figure className="flex flex-col gap-2">
      <figcaption className="flex items-baseline justify-between gap-2 text-xs text-muted-foreground">
        <span>{label}, last 72 hours</span>
        <span className="num">
          <span className={cn("font-medium", focus.gapPct >= 0 ? "text-premium" : "text-discount")}>{formatPct(focus.gapPct)}</span> · {TIME.format(focus.t)} ET
          {!focus.open && " · closed"}
        </span>
      </figcaption>
      <svg
        viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
        className="h-24 w-full touch-none overflow-visible"
        role="img"
        aria-label={`${label} gap over 72 hours, now ${formatPct(last.gapPct)}, ranging ${formatPct(geometry.min)} to ${formatPct(geometry.max)}`}
        onPointerMove={onMove}
        onPointerLeave={() => setHover(null)}
      >
        <defs>
          <linearGradient id={gradientId} x1="0" x2="0" y1="0" y2="1">
            <stop offset="0%" stopColor="var(--foreground)" stopOpacity="0.12" />
            <stop offset="100%" stopColor="var(--foreground)" stopOpacity="0" />
          </linearGradient>
        </defs>
        <line x1={0} x2={WIDTH} y1={geometry.zeroY} y2={geometry.zeroY} stroke="var(--border)" strokeDasharray="3 3" />
        <path d={`${geometry.path}L${xOf(last.t).toFixed(1)},${geometry.zeroY}L${xOf(t0).toFixed(1)},${geometry.zeroY}Z`} fill={`url(#${gradientId})`} />
        <path d={geometry.path} fill="none" stroke="var(--foreground)" strokeWidth={1.75} strokeLinejoin="round" strokeLinecap="round" className="draw-line" pathLength={1} />
        <line x1={xOf(focus.t)} x2={xOf(focus.t)} y1={0} y2={HEIGHT} stroke="var(--foreground)" strokeOpacity={hover === null ? 0 : 0.2} />
        <circle cx={xOf(focus.t)} cy={yOf(focus.gapPct)} r={4} fill="var(--card)" stroke="var(--foreground)" strokeWidth={2} />
      </svg>
      <p className="flex justify-between text-[11px] text-muted-foreground">
        <span>72h ago</span>
        <span>Dashed line is no gap</span>
        <span>Now</span>
      </p>
    </figure>
  );
}
