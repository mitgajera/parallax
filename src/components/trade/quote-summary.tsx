import { usd } from "@/components/app/fmt";
import { Roll } from "@/components/app/roll";
import { Glyph } from "@/components/asset/glyphs";
import type { QuoteResponse, TradeLeg } from "@/lib/trade/types";
import { formatBps, legValue, referenceComparison, type ReferenceComparison } from "./receipt";
import { formatCountdown, formatTokenAmount } from "./ticket-model";

const TONE: Record<ReferenceComparison["tone"], string> = { premium: "up", discount: "down", drift: "dim", none: "dim" };
const CELLS = ["You pay", "You receive", "Per share", "Real share", "Fees", "Expires"];
const SKELETON = ["", "w3", "w2"];

function Leg({ label, leg, minimum }: { label: string; leg: TradeLeg; minimum?: TradeLeg | null }) {
  return (
    <div>
      <small>{label}</small>
      <b className="mono">
        <Roll value={formatTokenAmount(leg.amountUi, leg.decimals)} /> <span className="u">{leg.symbol}</span>
      </b>
      <em className="mono">≈ {usd(leg.usd)}</em>
      {minimum && <em className="mono min">at least {legValue(minimum)}</em>}
    </div>
  );
}

export function QuoteGrid({ quote, remainingMs }: { quote: QuoteResponse | null; remainingMs: number }) {
  if (!quote) {
    return (
      <div className="q-g" aria-hidden>
        {CELLS.map((cell, index) => (
          <div key={cell}>
            <small>{cell}</small>
            <span className={`sk ${SKELETON[index % 3]}`} />
          </div>
        ))}
      </div>
    );
  }
  const expired = remainingMs <= 0;
  return (
    <div className="q-g">
      <Leg label="You pay" leg={quote.input} />
      <Leg label="You receive" leg={quote.output} minimum={quote.minOutput} />
      <div>
        <small>Per share</small>
        <b className="mono tokc">
          <Roll value={usd(quote.effectivePricePerShareUsd)} />
        </b>
        <em>Execution price</em>
      </div>
      <div>
        <small>Real share</small>
        {quote.referencePrice === null ? (
          <b className="na">–</b>
        ) : (
          <b className="mono">
            <Roll value={usd(quote.referencePrice)} />
          </b>
        )}
      </div>
      <div>
        <small>Fees</small>
        <b className="mono">{formatBps(quote.feeBps)} bps</b>
        <em>{quote.router || "–"}</em>
      </div>
      <div>
        <small>Expires</small>
        <b className={`mono${expired ? " dim" : ""}`}>{expired ? "Expired" : <>in <Roll value={formatCountdown(remainingMs)} /></>}</b>
      </div>
    </div>
  );
}

export function QuoteComparison({ quote }: { quote: QuoteResponse }) {
  const comparison = referenceComparison(quote);
  return (
    <>
      <Glyph name="info" />
      <span className={TONE[comparison.tone]}>{comparison.text}</span>
    </>
  );
}
