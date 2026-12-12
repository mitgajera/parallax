"use client";

import { useId, useState } from "react";
import { isUp, pct, usd } from "@/components/app/fmt";
import { Roll } from "@/components/app/roll";
import { Glyph } from "@/components/asset/glyphs";
import type { QuoteResponse } from "@/lib/trade/types";
import { formatBps, legValue, referenceComparison, type ReferenceComparison } from "./receipt";
import { formatCountdown } from "./ticket-model";

const TONE: Record<ReferenceComparison["tone"], string> = { premium: "up", discount: "down", drift: "dim", none: "dim" };
const ROUTERS: Record<string, string> = { jupiterz: "JupiterZ RFQ", iris: "Jupiter Iris", metis: "Jupiter Metis", dflow: "DFlow", okx: "OKX" };
const RING = 2 * Math.PI * 7;

export const routerName = (router: string) => ROUTERS[router.toLowerCase()] ?? router;

export function realCaption(quote: QuoteResponse): string {
  if (quote.referencePrice === null) return "Unavailable";
  if (quote.referenceSessionOpen !== true) return "Last close";
  return referenceComparison(quote).tone === "drift" ? "Stale" : "Live";
}

export function Countdown({ remainingMs, totalMs }: { remainingMs: number; totalMs: number }) {
  const expired = remainingMs <= 0;
  const share = totalMs > 0 ? Math.min(1, Math.max(0, remainingMs / totalMs)) : 0;
  return (
    <span className={`ring${expired ? " exp" : ""}`} title={expired ? "Quote expired" : "Quote refreshes when this runs out"}>
      <svg viewBox="0 0 18 18" aria-hidden>
        <circle cx="9" cy="9" r="7" />
        <circle className="arc" cx="9" cy="9" r="7" strokeDasharray={RING} strokeDashoffset={RING * (1 - share)} />
      </svg>
      {expired ? <span className="say">Expired</span> : <Roll className="mono" value={formatCountdown(remainingMs)} />}
    </span>
  );
}

function VsReal({ quote }: { quote: QuoteResponse }) {
  const comparison = referenceComparison(quote);
  if (quote.vsReferencePct === null || comparison.tone === "none") return <span className="dim say">No reference</span>;
  const up = isUp(quote.vsReferencePct);
  return (
    <span className={`vs ${comparison.tone === "drift" ? "dim" : up ? "up" : "down"}`}>
      <span aria-hidden>{up ? "▲" : "▼"}</span> <Roll value={pct(quote.vsReferencePct)} />
      <span className="say">{comparison.tone === "drift" ? " drift" : " vs real"}</span>
    </span>
  );
}

export function QuoteLine({ quote, tokenSymbol }: { quote: QuoteResponse | null; tokenSymbol: string }) {
  if (!quote) {
    return (
      <div className="ql" aria-hidden>
        <span className="sk" style={{ width: 120 }} />
        <span className="sk" style={{ width: 90 }} />
      </div>
    );
  }
  return (
    <div className="ql">
      <span className="qp">
        <small>{tokenSymbol} per share</small>
        <b className="mono tokc">
          <Roll value={usd(quote.effectivePricePerShareUsd)} />
        </b>
      </span>
      <span className="qp">
        <small>Real</small>
        {quote.referencePrice === null ? <b className="na">–</b> : <b className="mono"><Roll value={usd(quote.referencePrice)} /></b>}
      </span>
      <span className="qp">
        <small>vs real</small>
        <b className="mono">
          <VsReal quote={quote} />
        </b>
      </span>
    </div>
  );
}

export function QuoteDetails({ quote, remainingMs }: { quote: QuoteResponse | null; remainingMs: number }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  const comparison = quote ? referenceComparison(quote) : null;
  const expired = remainingMs <= 0;
  return (
    <div className={`qd${open ? " open" : ""}`}>
      <button type="button" className="qd-b" aria-expanded={open} aria-controls={id} onClick={() => setOpen((value) => !value)}>
        <span>Details</span>
        <span className="qd-s mono">
          {quote ? (
            <>
              {quote.minOutput && (
                <>
                  <span className="say">Min </span>
                  {legValue(quote.minOutput)}
                  {" · "}
                </>
              )}
              {formatBps(quote.feeBps)} bps
            </>
          ) : (
            "–"
          )}
        </span>
        <Glyph name="chev" />
      </button>
      <div className="qd-p" id={id} inert={!open}>
        <dl className="kv">
          <dt>Execution price</dt>
          <dd>
            {quote ? <Roll value={usd(quote.effectivePricePerShareUsd)} /> : "–"}
            <small className="say">Per share, from quoted amounts</small>
          </dd>
          <dt>Real share</dt>
          <dd>
            {quote?.referencePrice == null ? <span className="na">–</span> : <Roll value={usd(quote.referencePrice)} />}
            <small className="say">{quote ? realCaption(quote) : "Finnhub"}</small>
          </dd>
          <dt>vs real</dt>
          <dd className={comparison ? TONE[comparison.tone] : undefined}>
            <span className="say">{comparison?.text ?? "–"}</span>
          </dd>
          <dt>Minimum received</dt>
          <dd>
            {quote?.minOutput ? legValue(quote.minOutput) : "–"}
            <small className="say">After max slippage</small>
          </dd>
          <dt>Fees</dt>
          <dd>
            {quote ? `${formatBps(quote.feeBps)} bps` : "–"}
            <small className="say">{quote?.router ? `via ${routerName(quote.router)}` : "Router unknown"}</small>
          </dd>
          <dt>Quote</dt>
          <dd className={quote && expired ? "down" : undefined}>
            {!quote ? "–" : expired ? <span className="say">Expired</span> : <>expires in <Roll value={formatCountdown(remainingMs)} /></>}
          </dd>
        </dl>
      </div>
    </div>
  );
}
