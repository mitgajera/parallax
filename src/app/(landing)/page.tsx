import type { Metadata } from "next";
import { connection } from "next/server";
import { Suspense } from "react";
import { DataUnavailable } from "@/components/app/data-unavailable";
import { StaleNotice } from "@/components/app/stale-notice";
import { AppWindow } from "@/components/lp/app-window";
import { FeatureCards } from "@/components/lp/feature-cards";
import { FinalCta } from "@/components/lp/final-cta";
import { GapTape } from "@/components/lp/gap-tape";
import { Hero } from "@/components/lp/hero";
import { IssuerStrip } from "@/components/lp/issuer-strip";
import { LandingFooter } from "@/components/lp/landing-footer";
import { LandingNav } from "@/components/lp/landing-nav";
import { LandingRoot } from "@/components/lp/market-root";
import { WeekGrid } from "@/components/lp/week-grid";
import { loadLanding } from "@/lib/queries/load-landing";
import { pageMetadata } from "@/lib/share/metadata";

export const metadata: Metadata = pageMetadata({
  title: "Parallax | The ultimate terminal for stocks on Solana",
  absoluteTitle: true,
  description: "Every tokenized stock, ETF and commodity on Solana, priced against the real share. Market-session aware and netted for costs.",
  path: "/",
});

async function Landing() {
  await connection();
  const data = await loadLanding();
  if (!data) {
    return (
      <div className="lp">
        <LandingNav />
        <main id="main" className="wrap lp-down">
          <DataUnavailable className="lp-down-box" />
        </main>
      </div>
    );
  }
  return (
    <LandingRoot market={data.market} serverNow={data.now}>
      <LandingNav />
      <main id="main">
        <StaleNotice dataAt={data.recordedAt} now={data.now} className="stale-note lp-stale" />
        <Hero data={data} />
        <AppWindow data={data} />
        <IssuerStrip data={data} />
        <GapTape data={data} />
        <FeatureCards data={data} />
        <WeekGrid data={data} />
        <FinalCta data={data} />
      </main>
      <LandingFooter data={data} />
    </LandingRoot>
  );
}

export default function LandingPage() {
  return (
    <Suspense fallback={<div className="lp" aria-busy="true" />}>
      <Landing />
    </Suspense>
  );
}
