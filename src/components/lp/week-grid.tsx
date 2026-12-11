import type { LandingData } from "@/lib/queries/load-landing";
import { Reveal } from "./reveal";
import { WeekBoard } from "./week-board";
import "./sections.css";

const SESSION_HOURS = 6.5;
const TRADING_DAYS = 5;
const WEEK_HOURS = 168;

export function WeekGrid({ data }: { data: LandingData }) {
  const open = SESSION_HOURS * TRADING_DAYS;
  const drift = WEEK_HOURS - open;
  return (
    <div className="wrap">
      <section className="week">
        <Reveal className="wk reveal">
          <div>
            <span className="kicker">The week</span>
            <h2>Wall Street is open for {Math.round((open / WEEK_HOURS) * 100)}% of it.</h2>
            <p>The token never closes. Only while the market is open is a gap something you can trade. The rest of the week it is drift.</p>
            <div className="wstats">
              <div className="wrow">
                <i style={{ background: "var(--ink)" }} />
                <span>Wall Street is open</span>
                <b>{open} h</b>
              </div>
              <div className="wrow">
                <i style={{ background: "var(--tok-l)" }} />
                <span>Token trades, gap is tradable</span>
                <b>{open} h</b>
              </div>
              <div className="wrow">
                <i style={{ background: "rgba(91,61,245,.1)" }} />
                <span>Token trades, gap is drift</span>
                <b>{drift} h</b>
              </div>
            </div>
          </div>
          <WeekBoard serverNow={data.now} />
        </Reveal>
      </section>
    </div>
  );
}
