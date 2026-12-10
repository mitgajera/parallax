import type { Metadata } from "next";
import { Suspense } from "react";
import { RadarBody, RadarSkeleton } from "@/components/radar/radar-section";
import { ShareActions } from "@/components/share-actions";

export const metadata: Metadata = {
  title: "Liquidation Radar",
  description: "Which loans backed by tokenized stocks on Kamino get liquidated if Wall Street opens lower, read live from Solana.",
};

export default function RadarPage() {
  return (
    <>
      <section>
        <div className="mx-auto flex max-w-7xl flex-col gap-3 px-4 py-8 sm:px-6 sm:py-10">
          <h1 className="text-4xl font-semibold tracking-[-0.045em] text-balance sm:text-5xl">Liquidation Radar</h1>
          <p className="max-w-prose text-sm text-muted-foreground sm:text-base">
            Tokenized stocks back real loans on Kamino. When Wall Street reopens, a gap reprices every one of those loans at once. See how
            far the open has to drop before each loan is liquidated.
          </p>
          <ShareActions path="/radar" text="How much tokenized-stock debt on Solana gets liquidated if Wall Street opens lower? Live on Parallax" fileName="parallax-liquidation-radar" />
        </div>
      </section>
      <div className="mx-auto max-w-7xl px-4 pb-8 sm:px-6">
        <Suspense fallback={<RadarSkeleton />}>
          <RadarBody />
        </Suspense>
      </div>
    </>
  );
}
