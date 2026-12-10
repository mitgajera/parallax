import type { Metadata } from "next";
import { Suspense } from "react";
import { ShareActions } from "@/components/share-actions";
import { WeekendBody, WeekendSkeleton } from "@/components/weekend/weekend-section";

export const metadata: Metadata = {
  title: "Weekend Signal",
  description: "Tokenized stocks trade on Solana while Wall Street is closed. Their weekend move implies Monday's open, and we score it.",
};

export default function WeekendPage() {
  return (
    <>
      <section className="hairline-grid border-b">
        <div className="mx-auto flex max-w-7xl flex-col gap-3 px-4 py-8 sm:px-6 sm:py-10">
          <h1 className="font-display-wide text-2xl font-semibold tracking-tight text-balance sm:text-3xl">Weekend Signal</h1>
          <p className="max-w-prose text-sm text-muted-foreground sm:text-base">
            Tokenized stocks keep trading on Solana while Wall Street is closed. Their weekend move implies where Monday opens. We publish
            the forecast, then score it against the real open.
          </p>
          <p className="max-w-prose text-xs text-muted-foreground">
            Implied open = Friday close × token price now ÷ token price at Friday&apos;s close. Uses the most liquid token per asset. Not
            financial advice.
          </p>
          <ShareActions path="/weekend" text="Do weekend token moves on Solana call Monday's open? The Weekend Signal scorecard" fileName="parallax-weekend-signal" />
        </div>
      </section>
      <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6">
        <Suspense fallback={<WeekendSkeleton />}>
          <WeekendBody />
        </Suspense>
      </div>
    </>
  );
}
