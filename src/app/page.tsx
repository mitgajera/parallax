import type { Metadata } from "next";
import { Suspense } from "react";
import { LandingHero } from "@/components/hero/landing-hero";
import { ClockStrip, LiveTape, RadarTeaser, WeekBar, WeekendProof } from "@/components/landing/landing-live";
import { DataSources, FeatureTour, FinalCta, HowItWorks } from "@/components/landing/landing-sections";

export const metadata: Metadata = {
  title: { absolute: "Parallax · The real price of every tokenized stock" },
  description: "Tokenized stocks on Solana priced against the real share, market-session aware and netted for costs.",
};

export default function LandingPage() {
  return (
    <>
      <Suspense fallback={<div aria-hidden className="h-9 border-b" />}>
        <ClockStrip />
      </Suspense>
      <div className="pt-4">
        <LandingHero />
      </div>
      <Suspense fallback={<div aria-hidden className="h-[124px]" />}>
        <LiveTape />
      </Suspense>
      <HowItWorks />
      <Suspense fallback={null}>
        <WeekBar />
      </Suspense>
      <Suspense fallback={null}>
        <WeekendProof />
      </Suspense>
      <Suspense fallback={null}>
        <RadarTeaser />
      </Suspense>
      <FeatureTour />
      <DataSources />
      <FinalCta />
    </>
  );
}
