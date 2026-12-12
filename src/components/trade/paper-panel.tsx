"use client";

import { useState } from "react";
import { etTime, pct, usd } from "@/components/app/fmt";
import { Roll } from "@/components/app/roll";
import { Glyph } from "@/components/asset/glyphs";
import type { QuoteResponse } from "@/lib/trade/types";
import { addPaperTrade, paperPnl, removeTradesForMint } from "./paper";
import { usePaperBook } from "./use-paper-book";

interface PaperInput {
  mint: string;
  tokenSymbol: string;
  quote: QuoteResponse | null;
  quoteUsable: boolean;
}

export type Paper = ReturnType<typeof usePaper>;

export function usePaper({ mint, tokenSymbol, quote, quoteUsable }: PaperInput) {
  const { trades, save } = usePaperBook();
  const [notice, setNotice] = useState<string | null>(null);
  const mine = trades.filter((trade) => trade.mint === mint);
  const mark = quote?.effectivePricePerShareUsd ?? null;

  const simulate = () => {
    if (!quote || !quoteUsable) return;
    const trade = {
      id: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
      mint,
      symbol: tokenSymbol,
      side: quote.side,
      sizeUsd: quote.sizeUsd,
      entryPricePerShareUsd: quote.effectivePricePerShareUsd,
      at: Date.now(),
    };
    const saved = save(addPaperTrade(trades, trade));
    setNotice(
      saved
        ? `Paper ${quote.side} of ${usd(quote.sizeUsd)} recorded at ${usd(quote.effectivePricePerShareUsd)} per share.`
        : "Could not save in this browser (storage is blocked). Nothing was recorded.",
    );
  };

  const clear = () => {
    save(removeTradesForMint(trades, mint));
    setNotice("Paper trades for this token cleared.");
  };

  return { mine, mark, notice, quoteUsable, simulate, clear, tokenSymbol };
}

export function PaperGo({ paper }: { paper: Paper }) {
  return (
    <div className="go">
      <button type="button" className="btn pri" onClick={paper.simulate} disabled={!paper.quoteUsable} aria-describedby="modeHelp">
        Simulate fill
      </button>
      <p className="warn" id="modeHelp" role="status" aria-live="polite">
        <Glyph name="info" />
        {paper.notice ?? (paper.quoteUsable ? "Fills at the live preview price. No wallet, no funds." : "Needs a live preview. No wallet, no funds.")}
      </p>
    </div>
  );
}

const PAPER_PREVIEW = 3;

export function PaperLedger({ paper }: { paper: Paper }) {
  const { mine, mark } = paper;
  const [all, setAll] = useState(false);
  const shown = all ? mine : mine.slice(0, PAPER_PREVIEW);
  const total = mine.reduce((sum, trade) => { const pnl = paperPnl(trade, mark); return pnl === null || sum === null ? null : sum + pnl.pnlUsd; }, 0 as number | null);
  return (
    <section className="panel ledger" aria-labelledby="ledH">
      <div>
        <div className="led-h">
          <h2 id="ledH">
            Paper trades · {paper.tokenSymbol}
            {mine.length > 0 && <span className="led-n">{mine.length}</span>}
          </h2>
          {mine.length > 0 && (
            <button type="button" className="clr" onClick={paper.clear}>
              Clear
            </button>
          )}
        </div>
        {mine.length === 0 ? (
          <p>No paper trades yet. They stay in this browser only.</p>
        ) : (
          <>
            {total !== null && (
              <div className="led-sum">
                <span>Unrealized</span>
                <b className={`mono ${total >= 0 ? "up" : "down"}`}>{`${total >= 0 ? "+" : "−"}${usd(Math.abs(total))}`}</b>
              </div>
            )}
            <ul className={`pl${all ? " all" : ""}`}>
              {shown.map((trade) => {
                const pnl = paperPnl(trade, mark);
                return (
                  <li key={trade.id}>
                    <span>
                      <b>{trade.side === "buy" ? "Buy" : "Sell"}</b> <Roll className="mono" value={usd(trade.sizeUsd)} />
                    </span>
                    <span className={`mono r ${pnl === null ? "na" : pnl.pnlUsd >= 0 ? "up" : "down"}`}>
                      {pnl === null ? "–" : <Roll value={`${pnl.pnlUsd >= 0 ? "+" : "−"}${usd(Math.abs(pnl.pnlUsd))}`} />}
                    </span>
                    <small className="mono">
                      Entry {usd(trade.entryPricePerShareUsd)} · {etTime(trade.at, { month: "short", day: "numeric" })}
                    </small>
                    <small className="mono r">{pnl === null ? "" : pct(pnl.pnlPct)}</small>
                  </li>
                );
              })}
            </ul>
            {mine.length > PAPER_PREVIEW && (
              <button type="button" className="led-more" aria-expanded={all} onClick={() => setAll((v) => !v)}>
                {all ? "Show less" : `Show all ${mine.length}`}
              </button>
            )}
            <p>Unrealized, marked at the current preview price per share, before exit costs. Stored in this browser only.</p>
          </>
        )}
      </div>
    </section>
  );
}
