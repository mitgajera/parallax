"use client";

import { type CSSProperties, useEffect, useState } from "react";
import { compactUsd, etTime, usd } from "@/components/app/fmt";
import { IssuerLogo } from "@/components/app/logo";
import { Roll } from "@/components/app/roll";
import { shortMint } from "@/lib/format";
import { CANDLE_INTERVALS, DEFAULT_INTERVAL, intervalSpec, windowLabel } from "@/lib/market-activity/intervals";
import type { CandleInterval, HolderSection, TapeSection } from "@/lib/market-activity/types";
import { candleTitle, holderSpark, tradeKey, tradeSizeLabel } from "./activity-logic";
import { CandleChart, PRICE_CHART_KINDS, type PriceChartKind } from "./candle-chart";
import { Segmented } from "./gap-chart";
import { Glyph } from "./glyphs";
import { useActivity, useCandles } from "./use-activity";

const count = (n: number) => n.toLocaleString("en-US");
const NO_FRESH: ReadonlySet<string> = new Set();
const SPARK_W = 240;
const SPARK_H = 40;

function Skeleton({ rows = 3 }: { rows?: number }) {
  return (
    <div className="ma-sk" aria-hidden>
      {Array.from({ length: rows }, (_, i) => (
        <span key={i} className="sk" style={{ width: `${90 - i * 12}%` }} />
      ))}
    </div>
  );
}

function Candles({ rwaId }: { rwaId: string }) {
  const [interval, setCandleInterval] = useState<CandleInterval>(DEFAULT_INTERVAL);
  const [kind, setKind] = useState<PriceChartKind>("candles");
  const { state, retry } = useCandles(rwaId, interval);
  const [selectedAt, setSelectedAt] = useState(0);
  const section = state.section;
  const spec = intervalSpec(state.interval) ?? intervalSpec(interval)!;
  const current = state.interval === interval;
  const showError = state.failed?.interval === interval && state.failed.at >= selectedAt;
  const pick = (next: CandleInterval) => {
    setCandleInterval(next);
    setSelectedAt(Date.now());
  };
  const head = (
    <>
      <Segmented options={PRICE_CHART_KINDS} value={kind} onChange={setKind} label="Chart type" />
      <Segmented options={CANDLE_INTERVALS.map((s) => ({ id: s.id, label: s.id }))} value={interval} onChange={pick} label="Interval" />
    </>
  );

  if (showError) {
    return (
      <>
        <div className="ch-h">
          <h2>Price</h2>
          {head}
        </div>
        <div className="ma-err">
          <p>{intervalSpec(interval)!.id} candles are unavailable right now.</p>
          <button type="button" className="btn" onClick={retry}>
            Try again
          </button>
        </div>
      </>
    );
  }
  if (!section || (!current && section.status !== "ok")) {
    return (
      <>
        <div className="ch-h">
          <h2>Price</h2>
          {head}
        </div>
        <Skeleton rows={6} />
      </>
    );
  }
  if (section.status !== "ok") {
    return (
      <>
        <div className="ch-h">
          <h2>Price</h2>
          {head}
        </div>
        <p className="nochart">{spec.id} candles are unavailable right now.</p>
      </>
    );
  }
  const { token, unit, candles, perShareFrom, reference, referenceLabel } = section;
  const last = candles.at(-1);
  return (
    <>
      <div className="ch-h">
        <h2>
          Price
          <small>
            {token.symbol} · {token.issuerName} · {unit === "share" ? "per share" : "token price, not per share"}
          </small>
        </h2>
        <div className="ma-ch-r">
          {last && (
            <span className="mono ma-last">
              <Roll value={usd(last.c)} />
            </span>
          )}
          {head}
        </div>
      </div>
      <div className={current ? undefined : "ma-busy"} aria-busy={!current}>
        <CandleChart candles={candles} reference={reference} unit={unit} label={token.symbol} spec={spec} kind={kind} />
      </div>
      <div className="ch-f">
        <span>
          <span className="leg">
            {kind === "candles" ? (
              <>
                <i className="ma-k up" />
                <i className="ma-k down" />
              </>
            ) : (
              <i className="ma-k tok" />
            )}
            Token {unit === "share" ? "per share" : "price"}{kind === "candles" ? "" : ", close"}
          </span>
          {referenceLabel && (
            <span className="leg">
              <svg viewBox="0 0 14 6" aria-hidden>
                <line x1="0" x2="14" y1="3" y2="3" className="rf" />
              </svg>
              Real {referenceLabel} from our snapshots, dashed when closed
            </span>
          )}
        </span>
        <span>
          {state.stale && current && <span className="ma-stale">Refresh failed, showing last loaded · </span>}
          {spec.id} · {perShareFrom === null ? `last ${windowLabel(spec)}` : `per share from ${candleTitle(perShareFrom, spec.daily)}, when our multiplier record begins`}
          {spec.daily ? " · UTC days" : " · ET"}
          {!referenceLabel && (unit === "share" ? " · no real share price recorded in this window" : " · per share unit could not be confirmed")}
        </span>
      </div>
    </>
  );
}

function Ago({ at }: { at: number }) {
  const [now, setNow] = useState(at);
  useEffect(() => {
    const tick = () => setNow(Date.now());
    const first = window.setTimeout(tick, 0);
    const id = window.setInterval(tick, 1_000);
    return () => {
      window.clearTimeout(first);
      window.clearInterval(id);
    };
  }, [at]);
  const seconds = Math.max(0, Math.round((now - at) / 1000));
  return <>{seconds < 2 ? "just now" : seconds < 120 ? `${seconds}s ago` : `${Math.round(seconds / 60)}m ago`}</>;
}

function Tape({ section, stale, fresh }: { section: TapeSection | null; stale: boolean; fresh: ReadonlySet<string> }) {
  const at = section?.status === "ok" ? section.at : null;
  return (
    <section className="panel ma-tape" aria-labelledby="ma-tape-h">
      <div className="tt-h">
        <h2 id="ma-tape-h">Live trades</h2>
        <div className="ma-meta">
          {section?.status === "ok" && (
            <span className="ma-tks" title={section.tokens.map((t) => t.symbol).join(", ")}>
              {section.tokens.slice(0, 3).map((t) => (
                <em key={t.symbol}>{t.symbol}</em>
              ))}
              {section.tokens.length > 3 && <em>+{section.tokens.length - 3}</em>}
            </span>
          )}
          {at ? (
            <span className={`ma-pill${stale ? " stale" : ""}`} title={`Updated ${etTime(at, { second: "2-digit" })} ET`}>
              <i className="ma-dot" aria-hidden />
              {stale ? "Stale" : "Live"}
              <span className="ma-ago">
                <Ago at={at} />
              </span>
            </span>
          ) : null}
        </div>
      </div>
      {!section ? (
        <Skeleton rows={6} />
      ) : section.status !== "ok" ? (
        <p className="nochart">Recent trades are unavailable right now.</p>
      ) : section.trades.length === 0 ? (
        <p className="nochart">No swaps in the last 24 hours.</p>
      ) : (
        <>
          <div className="tp thd" aria-hidden>
            <span>Time ET</span>
            <span>Side</span>
            <span className="r">Size</span>
            <span className="r">Price</span>
            <span className="c-iss">Issuer</span>
            <span />
          </div>
          <ul className="trows" aria-label="Recent swaps, newest first">
            {section.trades.map((trade, index) => (
              <li key={tradeKey(trade)} className={fresh.has(tradeKey(trade)) ? "tp trow new" : "tp trow"} style={{ "--i": Math.min(index, 12) } as CSSProperties}>
                <span className="mono dim">{etTime(trade.t, { second: "2-digit" })}</span>
                <span className={trade.side === "buy" ? "up" : "down"}>
                  <span aria-hidden>{trade.side === "buy" ? "▲" : "▼"}</span> {trade.side === "buy" ? "Buy" : "Sell"}
                </span>
                <span className="r mono">
                  {tradeSizeLabel(trade.sizeUsd)}
                </span>
                <span className="r mono per">
                  {trade.price === null ? <span className="na">–</span> : usd(trade.price)}
                  {trade.price !== null && trade.unit === "token" && <small className="ma-u">token</small>}
                </span>
                <span className="c-iss ma-iss">
                  <IssuerLogo name={trade.issuerName} size={18} />
                  <span className="ma-sym">{trade.symbol}</span>
                </span>
                <a
                  className="ma-tx"
                  href={`https://solscan.io/tx/${encodeURIComponent(trade.txHash)}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label={`View ${trade.side} of ${trade.symbol} on Solscan (opens in a new tab)`}
                >
                  <Glyph name="ext" />
                </a>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}

function Holders({ section }: { section: HolderSection }) {
  if (section.status !== "ok") return <p className="nochart">Holder data is unavailable right now.</p>;
  const { token, count: total, countChange, top10Pct, top, chart } = section;
  const spark = holderSpark(chart, SPARK_W, SPARK_H);
  return (
    <>
      <div className="ma-hs">
        <div>
          <small>Holders</small>
          <b className="mono">{total === null ? <span className="na">–</span> : <Roll value={count(total)} />}</b>
          {countChange !== null && (
            <span className={countChange >= 0 ? "up" : "down"}>
              {countChange >= 0 ? "▲" : "▼"} {countChange >= 0 ? "+" : "−"}
              {count(Math.abs(countChange))} 7d
            </span>
          )}
        </div>
        <div>
          <small>Top 10 hold</small>
          <b className="mono">{top10Pct === null ? <span className="na">–</span> : <Roll value={`${top10Pct.toFixed(1)}%`} />}</b>
          {top10Pct !== null && (
            <span className="ma-bar" role="img" aria-label={`Top 10 wallets hold ${top10Pct.toFixed(1)}% of ${token.symbol}`}>
              <i style={{ width: `${top10Pct}%` }} />
            </span>
          )}
        </div>
      </div>
      {spark && (
        <svg className="ma-spark" viewBox={`0 0 ${SPARK_W} ${SPARK_H}`} preserveAspectRatio="none" role="img" aria-label={`${token.symbol} holder count over 7 days`}>
          <path d={spark} />
        </svg>
      )}
      {top.length > 0 && (
        <ol className="ma-hl" aria-label={`Top ${token.symbol} holders`}>
          {top.map((holder) => (
            <li key={holder.address}>
              <span className="mono dim">{holder.rank}</span>
              <a href={`https://solscan.io/account/${encodeURIComponent(holder.address)}`} target="_blank" rel="noopener noreferrer" className="mono" title={holder.address}>
                {shortMint(holder.address)}
              </a>
              {holder.label ? <span className="tag">{holder.label}</span> : <span />}
              <span className="r mono">{`${holder.pct.toFixed(2)}%`}</span>
              <span className="r mono dim">{compactUsd(holder.valueUsd)}</span>
            </li>
          ))}
        </ol>
      )}
    </>
  );
}

export function MarketActivity({ rwaId }: { rwaId: string }) {
  const { state, retry } = useActivity(rwaId);
  const data = state.status === "ok" ? state.data : null;
  const holders = data?.holders;
  const showHolders = !holders || holders.status !== "unsupported";

  if (state.status === "error") {
    return (
      <section className="panel ma-err" aria-label="Market activity">
        <p>{state.message}</p>
        <button type="button" className="btn" onClick={retry}>
          Try again
        </button>
      </section>
    );
  }

  return (
    <div className="ma" aria-busy={state.status === "loading"}>
      <section className="panel ch" aria-label="Price candles">
        <Candles rwaId={rwaId} />
      </section>
      <div className={showHolders ? "ma-row" : "ma-row solo"}>
        <Tape section={data?.tape ?? null} stale={state.status === "ok" && state.stale} fresh={state.status === "ok" ? state.fresh : NO_FRESH} />
        {showHolders && (
          <section className="panel ma-hold" aria-labelledby="ma-hold-h">
            <div className="tt-h">
              <h2 id="ma-hold-h">Holders</h2>
              <p>{holders?.status === "ok" ? `${holders.token.symbol} · ${holders.token.issuerName}` : ""}</p>
            </div>
            {holders ? <Holders section={holders} /> : <Skeleton rows={5} />}
          </section>
        )}
      </div>
    </div>
  );
}
