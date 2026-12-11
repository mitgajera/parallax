import { Crosshair } from "lucide-react";
import { PageHeader } from "@/components/page-header";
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
      <PageHeader
        icon={Crosshair}
        eyebrow="Opportunities"
        title="Gaps you can act on right now."
        description="Net after fees and slippage from live Jupiter quotes, assuming the token converges to the real price."
        note="Only gaps measured while the real market is open, recomputed in the last 15 minutes. Not financial advice."
      />
      <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6">
        <Suspense fallback={<OpportunitiesSkeleton />}>
          <OpportunitiesBody />
        </Suspense>
      </div>
    </>
  );
}
