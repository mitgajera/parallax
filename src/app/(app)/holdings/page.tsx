import type { Metadata } from "next";
import { Suspense } from "react";
import { PageKeysFoot, TopBar } from "@/components/app/top-bar";
import { HoldingsIdeas, HoldingsIdeasSkeleton } from "@/components/holdings/holdings-ideas";
import { HoldingsView } from "@/components/holdings/holdings-view";
import { pageMetadata } from "@/lib/share/metadata";
import "./holdings.css";

export const metadata: Metadata = pageMetadata({
  title: "Holdings",
  description: "See any Solana wallet's tokenized stocks at token price and at the real price, and catch lookalike impostor tokens.",
  path: "/holdings",
});

const INFO = (
  <>
    <h4>What a wallet&apos;s tokenized stocks are really worth</h4>
    <ul>
      <li>
        <b>Token value</b>: each position at its token price, per underlying share, including the dividend multiplier.
      </li>
      <li>
        <b>Real value</b>: the same shares at the real share price.
      </li>
      <li>
        <b>Carried</b>: the difference. Outside market hours it is drift against the last close, not a tradable premium.
      </li>
      <li>
        <b>P&amp;L</b>: only trades made through Parallax on this device, for the wallet shown. Average cost: each buy adds to the cost, a sell
        takes out the average cost of the shares sold. Shares held beyond those trades have no cost basis and are left out.
      </li>
      <li>
        <b>Premium paid</b>: the gap to the real price at entry vs now. Open P&amp;L splits into stock move (real price change), premium change
        (gap closing or widening) and fees and slippage (paid above the token price at entry).
      </li>
      <li>
        <b>Paper</b>: simulated trades from the Trade page, marked at the latest token price. Kept apart from real P&amp;L.
      </li>
      <li>
        <b>Most liquid now</b>: the deepest markets at their best token. Drift means the gap is not tradable right now (market closed or stale).
      </li>
      <li>
        <b>Lookalike check</b>: every token is matched against verified issuer mints; copies are flagged.
      </li>
    </ul>
  </>
);

export default function HoldingsPage() {
  return (
    <>
      <TopBar title="Holdings" info={INFO} />
      <div className="s-hold">
        <HoldingsView
          ideas={
            <Suspense fallback={<HoldingsIdeasSkeleton />}>
              <HoldingsIdeas />
            </Suspense>
          }
        />
      </div>
      <PageKeysFoot sources={["coingecko", "finnhub", "jupiter"]} advice />
    </>
  );
}
