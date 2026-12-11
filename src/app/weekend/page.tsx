import { CalendarClock } from "lucide-react";
import { Methodology } from "@/components/methodology";
import { PageHeader } from "@/components/page-header";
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
      <PageHeader
        icon={CalendarClock}
        eyebrow="Weekend Signal"
        title="Do weekend token moves call Monday's open?"
        description="Tokenized stocks keep trading on Solana while Wall Street is closed. We commit the implied Monday open on Solana before the bell, then score it against the real open."
      >
        <div className="flex flex-col gap-3">
          <ShareActions path="/weekend" text="Do weekend token moves on Solana call Monday's open? The Weekend Signal scorecard" fileName="parallax-weekend-signal" />
          <Methodology>
            <p>Implied open = Friday close × token price now ÷ token price at Friday&apos;s close. Uses the most liquid token per asset.</p>
            <p>Not financial advice.</p>
          </Methodology>
        </div>
      </PageHeader>
      <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6">
        <Suspense fallback={<WeekendSkeleton />}>
          <WeekendBody />
        </Suspense>
      </div>
    </>
  );
}
