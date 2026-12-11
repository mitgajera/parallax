"use client";

import { type CSSProperties, useEffect, useState } from "react";
import { formatCompactUsd, formatPct, formatUsd } from "@/lib/format";
import { cn } from "@/lib/utils";
import { BareLogo } from "./company-logo";
import { type ChartPoint, HeroChart } from "./hero-chart";
import { useMarketOpen } from "./market-root";
import { Roll } from "./roll";
import { useRotation } from "./hero-rotation";

export interface HeroView {
  ticker: string;
  name: string;
  image: string | null;
  realPrice: number;
  tokenPrice: number;
  gapPct: number;
  liquidityUsd: number;
  trace: ChartPoint[];
}

const RANGES = [1, 2, 3, 5, 10, 15, 20];
const FIRST_SCALE_MS = 700;

function GapScale({ gap }: { gap: number }) {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setReady(true), FIRST_SCALE_MS);
    return () => clearTimeout(timer);
  }, []);

  const range = RANGES.find((value) => value >= Math.abs(gap) * 1.2) ?? 20;
  const at = (pct: number) => Math.min(100, Math.max(0, 50 + (pct / range) * 50));
  const lo = Math.min(at(0), at(gap));
  const hi = Math.max(at(0), at(gap));

  return (
    <div className="scale" aria-hidden>
      <span className="axis" />
      <span>
        {[-range, -range / 2, 0, range / 2, range].map((pct) => (
          <span key={pct} className="tick" style={{ left: `${at(pct)}%` }}>
            {pct === 0 ? null : <span>{`${pct > 0 ? "+" : "−"}${Math.abs(Number(pct.toFixed(1)))}%`}</span>}
          </span>
        ))}
      </span>
      <span className={cn("band", gap >= 0 ? "up" : "down")} style={ready ? { left: `${lo}%`, width: `${hi - lo}%` } : undefined} />
      <span className="pin real" style={{ left: "50%" }}>
        <i />
        <span>real</span>
      </span>
      <span className="pin tok" style={{ left: ready ? `${at(gap)}%` : "50%" }}>
        <i />
        <span>token</span>
      </span>
    </div>
  );
}

export function HeroRuler({ heroes }: { heroes: HeroView[] }) {
  const open = useMarketOpen();
  const { index, shown, swapping, setPaused } = useRotation();
  const hero = heroes[index] ?? heroes[0];
  const label = heroes[shown] ?? hero;
  const gap = hero.gapPct;
  const dir = gap >= 0 ? "up" : "down";

  return (
    <div className="ruler in" style={{ "--i": 3 } as CSSProperties} onPointerEnter={() => setPaused(true)} onPointerLeave={() => setPaused(false)}>
      <div className="rhead">
        <span id="rlogo">
          <BareLogo ticker={label.ticker} image={label.image} />
        </span>
        <span className={cn("nmw", swapping && "out")}>
          <span className="nm">{label.name}</span>
          <span className="tk">
            {label.ticker} · {formatCompactUsd(label.liquidityUsd)} liquidity
          </span>
        </span>
      </div>
      <svg className="scrib go" id="rs" viewBox="0 0 70 56" style={{ "--dl": "1600ms" } as CSSProperties} aria-hidden>
        <path pathLength={1} d="M66 44 C 46 50, 22 40, 30 8 M30 8 L 20 18 M30 8 L 38 20" />
      </svg>
      <span className="hand go" id="rh" style={{ "--dl": "2200ms" } as CSSProperties} aria-hidden>
        {open ? "token trading against the share" : "token drifting from the close"}
      </span>
      <div className="nums">
        <div>
          <small>Real share · Finnhub</small>
          <b>
            <Roll value={formatUsd(hero.realPrice)} />
          </b>
        </div>
        <div className="t">
          <small>Token · Solana</small>
          <b>
            <Roll value={formatUsd(hero.tokenPrice)} />
          </b>
        </div>
        <div>
          <small>{open ? "Gap · live" : "Gap · drifting"}</small>
          <b className={dir}>
            <span aria-hidden>{gap >= 0 ? "▲" : "▼"}</span>
            <Roll value={formatPct(gap)} />
          </b>
        </div>
      </div>
      <GapScale gap={gap} />
      <HeroChart points={hero.trace} />
      <div className="rfoot">
        <span>
          <i />
          Real share
          <s />
          NYSE open
        </span>
        <span>Token vs real · 48h · Data by CoinGecko</span>
      </div>
    </div>
  );
}
