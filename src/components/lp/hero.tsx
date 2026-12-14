import Link from "next/link";
import type { CSSProperties } from "react";
import type { LandingData } from "@/lib/queries/load-landing";
import { downsample } from "@/lib/queries/trace";
import { HeroClock } from "./hero-clock";
import { HeroH1Logo, HeroRotation } from "./hero-rotation";
import { HeroRuler, type HeroView } from "./hero-ruler";
import "./hero.css";

const CHART_POINTS = 120;
const order = (i: number) => ({ "--i": i }) as CSSProperties;

export function Hero({ data }: { data: LandingData }) {
  const heroes: HeroView[] = data.heroes.map((hero) => ({
    ticker: hero.ticker,
    name: hero.name,
    image: hero.image,
    realPrice: hero.realPrice,
    tokenPrice: hero.tokenPrice,
    gapPct: hero.gapPct,
    liquidityUsd: hero.liquidityUsd,
    trace: downsample(hero.trace, CHART_POINTS).map(({ t, token, real, open }) => ({ t, token, real, open })),
  }));
  const marks = heroes.map(({ ticker, name, image }) => ({ ticker, name, image }));

  return (
    <div className="wrap">
      <section className="hero">
        <HeroRotation count={heroes.length}>
          <div>
            <span className="chip in" style={order(0)}>
              <span className="pulse" />
              <HeroClock nextOpenAt={data.market.nextOpenAt} serverNow={data.now} />
            </span>
            <h1 className="in" style={order(1)}>
              The ultimate <span className="keep">terminal <HeroH1Logo marks={marks} /></span>
              <br />
              <span className="tw">
                for stocks on Solana.
                <svg className="scrib go" id="tw" viewBox="0 0 300 20" preserveAspectRatio="none" style={{ "--dl": "900ms", "--dur": "800ms" } as CSSProperties} aria-hidden>
                  <path pathLength={1} d="M4 13 C 60 6, 120 5, 180 8 S 270 14, 296 6" />
                  <path pathLength={1} style={{ animationDelay: "1500ms" }} d="M30 17 C 100 12, 190 12, 262 15" />
                </svg>
              </span>
            </h1>
            <p className="lead in" style={order(2)}>
              Tokenized stocks trade on Solana all week. The real share trades 32.5 hours of it. Parallax measures the gap between them, tells you if it
              is real, and shows what is left after costs.
            </p>
            <div className="ctas in" style={order(3)}>
              <Link className="btn ink" href="/markets">
                Open the terminal <span className="arr" aria-hidden>→</span>
              </Link>
              <a className="btn line" href="#how">
                How it works
              </a>
              <svg className="scrib dd-cta" viewBox="0 0 60 40" style={{ "--dl": "2600ms" } as CSSProperties} aria-hidden>
                <path pathLength={1} d="M56 8 C 40 2, 16 6, 6 28 M6 28 L 4 15 M6 28 L 17 23" />
              </svg>
              <span className="hand dd-cta-t" style={{ "--dl": "3100ms" } as CSSProperties} aria-hidden>
                free, no wallet needed
              </span>
            </div>
            <p className="src in" style={order(4)}>
              Live data from <b>Coingecko</b>, <b>Finnhub</b>, <b>Jupiter</b> and <b>Kamino</b>, priced every minute.
            </p>
          </div>
          {heroes.length > 0 ? <HeroRuler heroes={heroes} /> : null}
        </HeroRotation>
      </section>
    </div>
  );
}
