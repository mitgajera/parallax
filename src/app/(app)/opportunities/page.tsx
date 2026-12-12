import type { Metadata } from "next";
import { Suspense } from "react";
import { PageKeysFoot, TopBar } from "@/components/app/top-bar";
import { OpportunitiesBody, OpportunitiesSkeleton } from "@/components/opportunities/opportunities-section";
import { MIN_ACTIONABLE_NET_PCT } from "@/lib/trade/types";
import { pageMetadata } from "@/lib/share/metadata";
import "./opportunities.css";

export const metadata: Metadata = pageMetadata({
  title: "Opportunities",
  description: "Tokenized stocks on Solana trading away from the real price, netted for fees and slippage from live Jupiter quotes.",
  path: "/opportunities",
});

export default function OpportunitiesPage() {
  return (
    <>
      <TopBar
        title="Opportunities"
        info={
          <>
            <h4>Net edge, only while the real market is open</h4>
            <ul>
              <li>
                <b>Gross gap</b>: token vs real share, stablecoin normalized.
              </li>
              <li>
                <b>Costs</b>: Jupiter slippage and fees, entry and exit, quoted at $100, $1K, $5K and $20K.
              </li>
              <li>
                <b>Net edge</b>: what is left if the token converges.
              </li>
              <li>
                <b>Max size</b>: the largest size still netting {MIN_ACTIONABLE_NET_PCT.toFixed(2)}% or more.
              </li>
            </ul>
            <p>Only gaps recomputed in the last 15 minutes. While NYSE is closed, stock gaps are drift, not opportunities. Not financial advice.</p>
          </>
        }
      />
      <div className="op">
        <Suspense fallback={<OpportunitiesSkeleton />}>
          <OpportunitiesBody />
        </Suspense>
      </div>
      <PageKeysFoot sources={["coingecko", "finnhub", "jupiter"]} advice />
    </>
  );
}
