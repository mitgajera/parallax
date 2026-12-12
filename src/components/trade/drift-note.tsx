"use client";

import { isUp, pct } from "@/components/app/fmt";
import { isOpenAt } from "@/components/app/market-card";
import { Roll } from "@/components/app/roll";
import { useNow } from "@/components/app/stores";
import { briefVerdict } from "@/components/asset/asset-logic";
import { Glyph } from "@/components/asset/glyphs";
import { useOpensIn } from "@/components/asset/use-opens-in";
import type { SessionState } from "@/lib/domain/types";
import type { TradeToken } from "./trade-data";

export interface SparkPoint {
  t: number;
  gap: number;
  open: boolean;
}

export interface MarketInfo {
  available: boolean;
  session: SessionState | null;
  now: number;
  marketName: string;
  spark: SparkPoint[];
}

const SPARK_W = 320;
const SPARK_H = 44;
const SPARK_WINDOW_MS = 72 * 3_600_000;
const SPARK_HOLE_MS = 40 * 60_000;

function Spark({ points, now }: { points: SparkPoint[]; now: number }) {
  if (points.length < 3) return <p className="sp-none">Not enough gap history yet</p>;
  const values = points.map((point) => point.gap);
  const lo = Math.min(0, ...values);
  const hi = Math.max(0, ...values);
  const span = hi - lo || 1;
  const t0 = now - SPARK_WINDOW_MS;
  const x = (t: number) => Math.max(0, ((t - t0) / SPARK_WINDOW_MS) * SPARK_W);
  const y = (v: number) => 3 + (SPARK_H - 6) * (1 - (v - lo) / span);
  let d = "";
  const bands: { x: number; w: number }[] = [];
  let bandStart: number | null = null;
  points.forEach((point, i) => {
    const gapBefore = i === 0 || point.t - points[i - 1].t > SPARK_HOLE_MS;
    d += `${gapBefore ? "M" : "L"}${x(point.t).toFixed(1)},${y(point.gap).toFixed(1)}`;
    const prev = points[i - 1];
    if (gapBefore && bandStart !== null && prev) {
      bands.push({ x: x(bandStart), w: Math.max(2, x(prev.t) - x(bandStart)) });
      bandStart = null;
    }
    if (point.open && bandStart === null) bandStart = point.t;
    if ((!point.open || i === points.length - 1) && bandStart !== null) {
      bands.push({ x: x(bandStart), w: Math.max(2, x(point.t) - x(bandStart)) });
      bandStart = null;
    }
  });
  const last = points[points.length - 1];
  return (
    <figure className="gspark">
      <svg className={isUp(last.gap) ? "up" : "down"} viewBox={`0 0 ${SPARK_W} ${SPARK_H}`} preserveAspectRatio="none" aria-hidden>
        {bands.map((band, i) => (
          <rect key={i} className="band" x={band.x.toFixed(1)} y={0} width={band.w.toFixed(1)} height={SPARK_H} />
        ))}
        <line className="zero" x1={0} x2={SPARK_W} y1={y(0).toFixed(1)} y2={y(0).toFixed(1)} />
        <path d={d} />
      </svg>
      <figcaption>
        <span>72h gap</span>
        <span>
          <i className="band-key" /> market open
        </span>
      </figcaption>
    </figure>
  );
}

function Status({ session, serverNow, marketName }: { session: SessionState | null; serverNow: number; marketName: string }) {
  const now = useNow(serverNow);
  const opensIn = useOpensIn(session, serverNow);
  if (!session) return <span className="mk">{marketName} status unavailable</span>;
  const open = isOpenAt(session, now);
  return (
    <span className={`mk${open ? " on" : ""}`}>
      <i aria-hidden />
      {open ? `${marketName} open` : `${marketName} closed`}
      {opensIn && (
        <>
          {" · opens in "}
          <Roll className="mono" value={opensIn} />
        </>
      )}
    </span>
  );
}

export function GapHero({ latest, preIpo, market }: { latest: TradeToken["latest"]; preIpo: boolean; market: MarketInfo }) {
  const view = briefVerdict(latest);
  const gap = latest?.gapPct ?? null;

  let body;
  if (!market.available) {
    body = (
      <div className="gh-msg">
        <Glyph name="info" />
        <span>
          <b>Market status unavailable.</b> Could not check whether this gap is live. Treat the quote as a plain swap.
        </span>
      </div>
    );
  } else if (!latest) {
    body = (
      <div className="gh-msg">
        <Glyph name="info" />
        <span>
          <b>No market on Solana yet.</b> No pool prices this token, so there is no gap to measure.
        </span>
      </div>
    );
  } else if (gap === null) {
    body = (
      <div className="gh-msg">
        <Glyph name="info" />
        <span>
          <b>No reference.</b> {preIpo ? "Pre-IPO, no listed share, so no gap." : "No real price, so no gap."}
        </span>
      </div>
    );
  } else {
    const up = isUp(gap);
    body = (
      <>
        <div className="gh-n">
          <b className={`qty mono ${up ? "up" : "down"}`}>
            <span aria-hidden>{up ? "▲" : "▼"}</span>
            <Roll value={pct(gap)} />
          </b>
          <span className={`gh-st${view.tradable ? " on" : ""}`}>
            {view.tradable ? <Glyph name="check" /> : <Glyph name="clock" />}
            {view.tradable ? `${view.label}, tradable now` : `${view.label}, not tradable`}
          </span>
        </div>
        <p className="gh-d">{view.detail}</p>
        <Spark points={market.spark} now={market.now} />
      </>
    );
  }

  return (
    <section className="panel ghero" aria-labelledby="ghH">
      <div className="gh-h">
        <h2 id="ghH">Gap vs real</h2>
        <Status session={market.session} serverNow={market.now} marketName={market.marketName} />
      </div>
      {body}
    </section>
  );
}
