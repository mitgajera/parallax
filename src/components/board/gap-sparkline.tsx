"use client";

import { type PointerEvent, useEffect, useId, useState } from "react";
import { pct, isUp } from "@/components/app/fmt";
import { clockAt } from "@/components/asset/activity-logic";
import { noDataSpans } from "@/lib/market-activity/gap";
import { type GapPoint, HOLE_MS, holes, linePath, makeScale, openBands, WINDOW_MS } from "./gap-chart-geometry";

const SPARK_W = 132;
const SPARK_H = 30;

export function RowSpark({ points, now }: { points: readonly GapPoint[] | undefined; now: number }) {
  if (!points || points.length < 3) return <span className="nospark">No history yet</span>;
  const scale = makeScale(points, now, SPARK_W, SPARK_H, 2);
  const last = points[points.length - 1];
  const zero = scale.y(0).toFixed(1);
  return (
    <svg className={`spark ${last.gap >= 0 ? "up" : "down"}`} viewBox={`0 0 ${SPARK_W} ${SPARK_H}`} preserveAspectRatio="none" aria-hidden>
      <g className="bands">
        {openBands(points, scale).map((band) => (
          <rect key={band.x} x={band.x.toFixed(1)} y={0} width={band.width.toFixed(1)} height={SPARK_H} />
        ))}
      </g>
      {holes(points, scale).map((hole) => (
        <line key={hole.x1} className="bridge" x1={hole.x1.toFixed(1)} y1={hole.y1.toFixed(1)} x2={hole.x2.toFixed(1)} y2={hole.y2.toFixed(1)} />
      ))}
      <line x1={0} x2={SPARK_W} y1={zero} y2={zero} />
      <path d={linePath(points, scale)} pathLength={1} />
      <circle cx={scale.x(last.t).toFixed(1)} cy={scale.y(last.gap).toFixed(1)} r={2.2} />
    </svg>
  );
}

const BIG_W = 400;
const BIG_H = 170;
const DAY = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", weekday: "short" });
const HOUR_MS = 3_600_000;
const LABEL_EDGE = 18;

function etMidnights(from: number, to: number): number[] {
  const out: number[] = [];
  for (let t = Math.ceil(from / HOUR_MS) * HOUR_MS; t <= to; t += HOUR_MS) if (clockAt(t, false).minutes === 0) out.push(t);
  return out;
}
const AT = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", weekday: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });

const MIN_POINTS = 36;

type Load = { mint: string } & ({ status: "loading" } | { status: "error" } | { status: "ok"; points: GapPoint[] });

interface ApiPoint {
  t: number;
  gapPct: number;
  open: boolean;
}

export function BigGapChart({ mints, now }: { mints: readonly string[]; now: number }) {
  const mint = mints.join(",");
  const [load, setLoad] = useState<Load>({ mint, status: "loading" });
  const [hover, setHover] = useState<number | null>(null);
  const patternId = useId().replace(/:/g, "");

  useEffect(() => {
    const controller = new AbortController();
    const loadOne = (one: string) =>
      fetch(`/api/gap-history/${encodeURIComponent(one)}`, { signal: controller.signal })
        .then((response) => (response.ok ? response.json() : Promise.reject(new Error(String(response.status)))))
        .then((body: { points: ApiPoint[] }) => body.points.filter((p) => p.t >= now - WINDOW_MS).map((p) => ({ t: p.t, gap: p.gapPct, open: p.open })))
        .catch((error) => (controller.signal.aborted ? Promise.reject(error) : null));
    Promise.all(mint.split(",").map(loadOne))
      .then((all) => {
        const found = all.filter((points): points is GapPoint[] => points !== null);
        if (found.length === 0) throw new Error("no history");
        const [first] = found;
        const points = first.length >= MIN_POINTS ? first : found.reduce((most, next) => (next.length > most.length ? next : most), first);
        setLoad({ mint, status: "ok", points });
      })
      .catch(() => {
        if (!controller.signal.aborted) setLoad({ mint, status: "error" });
      });
    return () => controller.abort();
  }, [mint, now]);

  const current = load.mint === mint ? load : ({ mint, status: "loading" } as const);
  if (current.status === "loading") return <div className="mk-chart-skel" aria-hidden />;
  if (current.status === "error") return <div className="nochart">History is unavailable right now.</div>;
  const points = current.points;
  if (points.length < 3) return <div className="nochart">Not enough history yet. Parallax records a snapshot every minute; this company needs a few hours.</div>;

  const scale = makeScale(points, now, BIG_W, BIG_H, 8, 0.2);
  const last = points[points.length - 1];
  const t0 = now - WINDOW_MS;
  const focus = hover === null ? null : points[hover];
  const fx = focus ? scale.x(focus.t) : 0;

  const onMove = (event: PointerEvent<SVGSVGElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    const t = t0 + ((event.clientX - box.left) / box.width) * WINDOW_MS;
    let best = 0;
    for (let i = 1; i < points.length; i++) if (Math.abs(points[i].t - t) < Math.abs(points[best].t - t)) best = i;
    setHover(best);
  };

  return (
    <>
      <svg
        className={`big ${last.gap >= 0 ? "up" : "down"}${focus ? " hov" : ""}`}
        viewBox={`0 0 ${BIG_W} ${BIG_H}`}
        role="img"
        aria-label={`Gap over the last 72 hours, now ${pct(last.gap)}`}
        onPointerMove={onMove}
        onPointerLeave={() => setHover(null)}
      >
        <defs>
          <pattern id={patternId} width={6} height={6} patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
            <line className="hatch" x1={0} y1={0} x2={0} y2={6} />
          </pattern>
        </defs>
        <g className="bands">
          {openBands(points, scale).map((band) => (
            <g key={band.x}>
              <rect x={band.x} y={0} width={band.width} height={BIG_H} />
              <line x1={band.x} x2={band.x + band.width} y1={0.5} y2={0.5} />
            </g>
          ))}
        </g>
        <g className="nd">
          {noDataSpans(
            points.map((p) => p.t),
            t0,
            now,
            HOLE_MS,
          ).map((span) => {
            const x1 = scale.x(span.from);
            const x2 = scale.x(span.to);
            return (
              <g key={span.from}>
                <rect x={x1.toFixed(1)} y={0} width={Math.max(0, x2 - x1).toFixed(1)} height={BIG_H} style={{ fill: `url(#${patternId})` }} />
                {x2 - x1 > 60 && (
                  <text x={((x1 + x2) / 2).toFixed(1)} y={16}>
                    No data
                  </text>
                )}
              </g>
            );
          })}
        </g>
        <line className="zero" x1={0} x2={BIG_W} y1={scale.y(0)} y2={scale.y(0)} />
        {holes(points, scale).map((hole) => (
          <line key={hole.x1} className="bridge" x1={hole.x1.toFixed(1)} y1={hole.y1.toFixed(1)} x2={hole.x2.toFixed(1)} y2={hole.y2.toFixed(1)} />
        ))}
        <path className="ln" d={linePath(points, scale)} pathLength={1} />
        {etMidnights(t0, now)
          .filter((t) => scale.x(t) > LABEL_EDGE && scale.x(t) < BIG_W - LABEL_EDGE)
          .map((t) => (
            <text key={t} x={scale.x(t).toFixed(1)} y={BIG_H - 4} textAnchor="middle">
              {DAY.format(t)}
            </text>
          ))}
        <line className="cx" x1={fx} x2={fx} y1={0} y2={BIG_H} />
        <circle className="cd" r={3.5} cx={fx} cy={focus ? scale.y(focus.gap) : 0} />
      </svg>
      <div className={`bigtip${focus ? " on" : ""}`} style={{ left: `clamp(0px, calc(${((fx / BIG_W) * 100).toFixed(2)}% - 60px), calc(100% - 190px))` }} aria-hidden>
        {focus && (
          <>
            <b className={isUp(focus.gap) ? "up" : "down"}>{pct(focus.gap)}</b> {AT.format(focus.t)} ET · {focus.open ? "NYSE open" : "closed"}
          </>
        )}
      </div>
    </>
  );
}
