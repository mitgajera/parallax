"use client";

import { RollingNumber } from "@/components/rolling-number";
import { useState } from "react";
import { formatNyTime, formatPct, formatUsd } from "@/lib/format";
import type { QuoteResponse } from "@/lib/trade/types";
import { cn } from "@/lib/utils";
import { addPaperTrade, paperPnl, removeTradesForMint } from "./paper";
import { usePaperBook } from "./use-paper-book";

const BUTTON_CLASS =
  "inline-flex h-10 items-center justify-center rounded-lg px-4 text-sm font-medium transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background focus-visible:outline-none disabled:pointer-events-none disabled:opacity-50";

interface PaperPanelProps {
  mint: string;
  tokenSymbol: string;
  quote: QuoteResponse | null;
  quoteUsable: boolean;
}

export function PaperPanel({ mint, tokenSymbol, quote, quoteUsable }: PaperPanelProps) {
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
        ? `Paper ${quote.side} of ${formatUsd(quote.sizeUsd)} recorded at ${formatUsd(quote.effectivePricePerShareUsd)} per share.`
        : "Could not save in this browser (storage is blocked). Nothing was recorded.",
    );
  };

  return (
    <div className="flex flex-col gap-4">
      <button type="button" onClick={simulate} disabled={!quoteUsable} className={cn(BUTTON_CLASS, "w-full bg-primary text-primary-foreground hover:bg-primary/85")}>
        Simulate fill
      </button>
      <p role="status" aria-live="polite" className="min-h-4 text-xs text-muted-foreground">
        {notice ?? (quoteUsable ? "Fills at the live preview price. No wallet, no funds." : "Waiting for a live preview to simulate against.")}
      </p>

      <section aria-labelledby="paper-ledger-heading" className="flex flex-col gap-3 border-t pt-4">
        <div className="flex items-center justify-between gap-3">
          <h3 id="paper-ledger-heading" className="text-sm font-semibold">
            Paper trades · {tokenSymbol}
          </h3>
          {mine.length > 0 && (
            <button
              type="button"
              onClick={() => {
                save(removeTradesForMint(trades, mint));
                setNotice("Paper trades for this token cleared.");
              }}
              className={cn(BUTTON_CLASS, "h-10 px-3 text-xs text-muted-foreground hover:bg-muted hover:text-foreground")}
            >
              Clear
            </button>
          )}
        </div>
        {mine.length === 0 ? (
          <p className="text-sm text-muted-foreground">No paper trades yet. They stay in this browser only.</p>
        ) : (
          <>
            <ul className="flex flex-col divide-y border-y">
              {mine.map((trade) => {
                const pnl = paperPnl(trade, mark);
                return (
                  <li key={trade.id} className="grid grid-cols-[1fr_auto] gap-x-3 gap-y-0.5 py-2.5 text-sm">
                    <span>
                      <span className="font-medium capitalize">{trade.side}</span> <span className="num"><RollingNumber value={formatUsd(trade.sizeUsd)} /></span>
                    </span>
                    <span className={cn("num text-right font-medium", pnl === null ? "text-muted-foreground" : pnl.pnlUsd >= 0 ? "text-premium" : "text-discount")}>
                      {pnl === null ? "n/a" : `${pnl.pnlUsd >= 0 ? "+" : "−"}${formatUsd(Math.abs(pnl.pnlUsd))}`}
                    </span>
                    <span className="num text-xs text-muted-foreground">
                      Entry {formatUsd(trade.entryPricePerShareUsd)} · now {formatUsd(mark)} · {formatNyTime(trade.at)}
                    </span>
                    <span className="num text-right text-xs text-muted-foreground">{pnl === null ? "" : formatPct(pnl.pnlPct)}</span>
                  </li>
                );
              })}
            </ul>
            <p className="text-xs text-muted-foreground">
              Unrealized, marked at the current preview price per share, before exit costs. Stored in this browser only.
            </p>
          </>
        )}
      </section>
    </div>
  );
}
