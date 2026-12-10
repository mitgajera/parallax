import type { Metadata } from "next";
import { Suspense } from "react";
import { OpportunitiesBody } from "@/components/opportunities/opportunities-section";
import { OpportunitiesSkeleton } from "@/components/opportunities/opportunities-states";

export const metadata: Metadata = {
  title: "Opportunities",
  description: "Tokenized stocks on Solana trading away from the real price, netted for fees and slippage from live Jupiter quotes.",
};

export default function OpportunitiesPage() {
  return (
    <>
      <section>
        <div className="mx-auto flex max-w-7xl flex-col gap-3 px-4 py-8 sm:px-6 sm:py-10">
          <h1 className="text-4xl font-semibold tracking-[-0.045em] text-balance sm:text-5xl">Opportunities</h1>
          <p className="max-w-prose text-sm text-muted-foreground sm:text-base">
            Net after fees and slippage from live Jupiter quotes. Assumes the token converges to the real price.
          </p>
          <p className="max-w-prose text-xs text-muted-foreground">
            Only gaps measured while the real market is open, recomputed in the last 15 minutes. Not financial advice.
          </p>
        </div>
      </section>
      <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6">
        <Suspense fallback={<OpportunitiesSkeleton />}>
          <OpportunitiesBody />
        </Suspense>
      </div>
    </>
  );
}
