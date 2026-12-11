import { Medal } from "lucide-react";
import { Methodology } from "@/components/methodology";
import { PageHeader } from "@/components/page-header";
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
      <PageHeader
        icon={Medal}
        eyebrow="Issuer Tracking Score"
        title="Which issuer tracks the real share best."
        description={`How closely each issuer's tokens follow the real price while the market is open, over the last ${ISSUER_WINDOW_DAYS} days. Each card also shows a head-to-head count on the stocks two issuers share.`}
      >
        <div className="flex flex-col gap-3">
          <ShareActions path="/issuers" text="Which tokenized stock issuers on Solana track the real price best" fileName="parallax-issuer-score" />
          <Methodology summary="How it's scored">
            <p>
              A token scores 100 − 100 × the average of its typical (median) and 90th percentile absolute gap, in percent, so a 0.5% average error scores
              50. The issuer score is the plain average of its token scores.
            </p>
            <p>
              Only tokens with at least {MIN_TRACKING_SAMPLES} open-market samples and ${MIN_TRACKING_LIQUIDITY_USD / 1000}K median liquidity are scored.
              Built from Parallax snapshots of CoinGecko token prices against Finnhub reference prices. Updates every 10 minutes.
            </p>
          </Methodology>
        </div>
      </PageHeader>
      <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6">
        <Suspense fallback={<IssuersSkeleton />}>
          <IssuersBody />
        </Suspense>
      </div>
    </>
  );
}
