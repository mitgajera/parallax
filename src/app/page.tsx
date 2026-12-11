import type { Metadata } from "next";
import { LandingHero } from "@/components/hero/landing-hero";
import { DataSources, FeatureTour, FinalCta, HowItWorks } from "@/components/landing/landing-sections";

export const metadata: Metadata = {
  title: { absolute: "Parallax · The real price of every tokenized stock" },
  description: "Tokenized stocks on Solana priced against the real share, market-session aware and netted for costs.",
};

export default function LandingPage() {
  return (
    <>
      <LandingHero />
      <HowItWorks />
      <FeatureTour />
      <DataSources />
      <FinalCta />
    </>
  );
}
