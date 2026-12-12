"use client";

import Link from "next/link";
import { useAssetLookup } from "@/components/app/asset-index";
import { usd } from "@/components/app/fmt";
import { Logo } from "@/components/app/logo";
import { usePaperBook } from "@/components/trade/use-paper-book";
import { shortMint } from "@/lib/format";
import { Card, Empty, SkelLines } from "./card";
import { useHydrated, useJournal, when } from "./use-local";

const LATEST = 3;

function Side({ side }: { side: "buy" | "sell" }) {
  return <span className={`pf-side ${side}`}>{side === "buy" ? "Buy" : "Sell"}</span>;
}

export function ActivityCard({ address }: { address: string | null }) {
  const hydrated = useHydrated();
  const journal = useJournal();
  const { trades: paper } = usePaperBook();
  const { byMint } = useAssetLookup();
  const mine = address ? journal.filter((entry) => entry.wallet === address).length : null;

  const label = (mint: string, symbol?: string) => {
    const ref = byMint.get(mint);
    return { ticker: ref?.ticker ?? null, text: symbol ?? ref?.symbol ?? shortMint(mint) };
  };

  return (
    <Card title="Activity on this device">
      {!hydrated ? (
        <SkelLines n={4} />
      ) : (
        <div className="pf-act">
          <div>
            <div className="pf-cnt">
              <b className="mono">{journal.length}</b>
              <span>
                live trade{journal.length === 1 ? "" : "s"}
                {mine !== null && journal.length > 0 && ` · ${mine} from this wallet`}
              </span>
            </div>
            {journal.length === 0 ? (
              <Empty>
                No live trades made through Parallax in this browser. <Link href="/opportunities">Find a gap</Link>
              </Empty>
            ) : (
              <ul className="pf-rows tight">
                {journal.slice(0, LATEST).map((entry) => {
                  const { ticker, text } = label(entry.mint);
                  return (
                    <li key={entry.signature}>
                      <Link href={`/trade/${encodeURIComponent(entry.mint)}`}>
                        {ticker ? <Logo ticker={ticker} image={`/api/logo/${encodeURIComponent(entry.mint)}`} size={22} /> : <span className="pf-dot" aria-hidden />}
                        <span className="pf-nm">
                          <b>
                            <Side side={entry.side} /> {text}
                          </b>
                          <em>
                            {when(entry.at)}
                            {entry.wallet !== address && ` · wallet ${shortMint(entry.wallet)}`}
                          </em>
                        </span>
                        <span className="pf-v mono">{usd(entry.usdcAmount)}</span>
                      </Link>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
          <div>
            <div className="pf-cnt">
              <b className="mono">{paper.length}</b>
              <span>paper trade{paper.length === 1 ? "" : "s"}, simulated</span>
            </div>
            {paper.length === 0 ? (
              <Empty>
                No paper trades yet. <Link href="/markets">Pick a company</Link> and try one, nothing is signed.
              </Empty>
            ) : (
              <ul className="pf-rows tight">
                {paper.slice(0, LATEST).map((trade) => {
                  const { ticker, text } = label(trade.mint, trade.symbol);
                  return (
                    <li key={trade.id}>
                      <Link href={`/trade/${encodeURIComponent(trade.mint)}`}>
                        {ticker ? <Logo ticker={ticker} image={`/api/logo/${encodeURIComponent(trade.mint)}`} size={22} /> : <span className="pf-dot" aria-hidden />}
                        <span className="pf-nm">
                          <b>
                            <Side side={trade.side} /> {text}
                          </b>
                          <em>{when(trade.at)}</em>
                        </span>
                        <span className="pf-v mono">{usd(trade.sizeUsd)}</span>
                      </Link>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </div>
      )}
    </Card>
  );
}
