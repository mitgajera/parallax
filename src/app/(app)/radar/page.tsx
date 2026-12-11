import { Radar } from "lucide-react";
import { PageHeader } from "@/components/page-header";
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
      <PageHeader
        icon={Radar}
        eyebrow="Liquidation Radar"
        title="What breaks if Wall Street opens lower."
        description="Tokenized stocks back real loans on Kamino. When the market reopens, a gap reprices all of them at once. See how far the open has to drop before each loan is liquidated."
      >
        <ShareActions path="/radar" text="How much tokenized-stock debt on Solana gets liquidated if Wall Street opens lower? Live on Parallax" fileName="parallax-liquidation-radar" />
      </PageHeader>
      <div className="mx-auto max-w-7xl px-4 pb-8 sm:px-6">
        <Suspense fallback={<RadarSkeleton />}>
          <RadarBody />
        </Suspense>
      </div>
    </>
  );
}
