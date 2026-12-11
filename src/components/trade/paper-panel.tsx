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

export function PaperLedger({ paper, shown }: { paper: Paper; shown: boolean }) {
  const { mine, mark } = paper;
  return (
    <div className="ledger" aria-labelledby="ledH" inert={!shown}>
      <div>
        <div className="led-h">
          <h3 id="ledH">Paper trades · {paper.tokenSymbol}</h3>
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
            <ul className="pl">
              {mine.map((trade) => {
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
                      Entry {usd(trade.entryPricePerShareUsd)} · now {usd(mark)} · {etTime(trade.at, { month: "short", day: "numeric" })} ET
                    </small>
                    <small className="mono r">{pnl === null ? "" : pct(pnl.pnlPct)}</small>
                  </li>
                );
              })}
            </ul>
            <p>Unrealized, marked at the current preview price per share, before exit costs. Stored in this browser only.</p>
          </>
        )}
      </div>
    </div>
  );
}
