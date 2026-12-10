import type { Metadata } from "next";
import { Suspense } from "react";
import { IssuersBody, IssuersSkeleton } from "@/components/issuers/issuers-section";
import { ShareActions } from "@/components/share-actions";
import { ISSUER_WINDOW_DAYS, MIN_TRACKING_LIQUIDITY_USD, MIN_TRACKING_SAMPLES } from "@/lib/issuers/model";

export const metadata: Metadata = {
  title: "Issuer Tracking Score",
  description: "Which tokenized stock issuers track the real price best on Solana, scored from our own open-market snapshots.",
};

export default function IssuersPage() {
  return (
    <>
      <section className="hairline-grid border-b">
        <div className="mx-auto flex max-w-7xl flex-col gap-3 px-4 py-8 sm:px-6 sm:py-10">
          <h1 className="font-display-wide text-2xl font-semibold tracking-tight text-balance sm:text-3xl">Issuer Tracking Score</h1>
          <p className="max-w-prose text-sm text-muted-foreground sm:text-base">
            How closely each issuer&apos;s tokenized stocks follow the real price while the market is open, over the last {ISSUER_WINDOW_DAYS} days.
            Issuers list different stocks, so each card also shows a head-to-head count on the stocks they share.
          </p>
          <p className="max-w-prose text-xs text-muted-foreground">
            A token scores 100 − 100 × the average of its typical (median) and 90th percentile absolute gap, in percent, so a 0.5% average error
            scores 50. The issuer score is the plain average of its token scores. Only tokens with at least {MIN_TRACKING_SAMPLES} open-market
            samples and ${MIN_TRACKING_LIQUIDITY_USD / 1000}K median liquidity are scored. Built from Parallax snapshots of CoinGecko token prices
            against Finnhub reference prices. Updates every 10 minutes.
          </p>
          <ShareActions path="/issuers" text="Which tokenized stock issuers on Solana track the real price best" fileName="parallax-issuer-score" />
        </div>
      </section>
      <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6">
        <Suspense fallback={<IssuersSkeleton />}>
          <IssuersBody />
        </Suspense>
      </div>
    </>
  );
}
