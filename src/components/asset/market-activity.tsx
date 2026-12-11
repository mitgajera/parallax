"use client";

import type { CSSProperties } from "react";
import { compactUsd, etTime, usd } from "@/components/app/fmt";
import { IssuerLogo } from "@/components/app/logo";
import { Roll } from "@/components/app/roll";
import { shortMint } from "@/lib/format";
import type { CandleSection, HolderSection, TapeSection } from "@/lib/market-activity/types";
import { holderSpark, tradeSizeLabel } from "./activity-logic";
import { CandleChart } from "./candle-chart";
import { Glyph } from "./glyphs";
import { useActivity } from "./use-activity";

const count = (n: number) => n.toLocaleString("en-US");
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

function Candles({ section }: { section: CandleSection | null }) {
  if (!section) return <Skeleton rows={6} />;
  if (section.status !== "ok") return <p className="nochart">Hourly candles are unavailable right now.</p>;
  const { token, unit, candles, reference, referenceLabel } = section;
  const last = candles.at(-1);
  return (
    <>
      <div className="ch-h">
        <h2>
          Price candles
          <small>
            {token.symbol} · {token.issuerName} · 1h · {unit === "share" ? "per share" : "token price, not per share"}
          </small>
        </h2>
        {last && (
          <span className="mono ma-last">
            <Roll value={usd(last.c)} />
          </span>
        )}
      </div>
      <CandleChart candles={candles} reference={reference} unit={unit} label={token.symbol} />
      <div className="ch-f">
        <span>
          <span className="leg">
            <i className="ma-k up" />
            <i className="ma-k down" />
            Token {unit === "share" ? "per share" : "price"}
          </span>
          {referenceLabel && (
            <span className="leg">
              <svg viewBox="0 0 14 6" aria-hidden>
                <line x1="0" x2="14" y1="3" y2="3" className="rf" />
              </svg>
              Real {referenceLabel}, dashed when closed
            </span>
          )}
        </span>
        {!referenceLabel && <span>{unit === "share" ? "No real share price recorded in this window" : "Per share unit could not be confirmed"}</span>}
      </div>
    </>
  );
}

function Tape({ section, asOf, stale }: { section: TapeSection | null; asOf: number | null; stale: boolean }) {
  return (
    <section className="panel ma-tape" aria-labelledby="ma-tape-h">
      <div className="tt-h">
        <h2 id="ma-tape-h">Live trades</h2>
        <p>
          {section?.status === "ok" ? `${section.tokens.map((t) => t.symbol).join(", ")} · ` : ""}
          {asOf ? (
            <span className={stale ? "ma-stale" : "ma-live"}>
              {stale ? "Stale since" : "Updated"} {etTime(asOf, { second: "2-digit" })} ET
            </span>
          ) : null}
        </p>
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
              <li key={`${trade.mint}:${trade.id}`} className="tp trow" style={{ "--i": Math.min(index, 12) } as CSSProperties}>
                <span className="mono dim">{etTime(trade.t, { second: "2-digit" })}</span>
                <span className={trade.side === "buy" ? "up" : "down"}>
                  <span aria-hidden>{trade.side === "buy" ? "▲" : "▼"}</span> {trade.side === "buy" ? "Buy" : "Sell"}
                </span>
                <span className="r mono">
                  <Roll value={tradeSizeLabel(trade.sizeUsd)} />
                </span>
                <span className="r mono per">
                  {trade.price === null ? <span className="na">–</span> : <Roll value={usd(trade.price)} />}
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
        <Candles section={data?.candles ?? null} />
      </section>
      <div className={showHolders ? "ma-row" : "ma-row solo"}>
        <Tape section={data?.tape ?? null} asOf={data?.asOf ?? null} stale={state.status === "ok" && state.stale} />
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
      <p className="ma-attr">Data by CoinGecko · onchain trades, candles and holders</p>
    </div>
  );
}
