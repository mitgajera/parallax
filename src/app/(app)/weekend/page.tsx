import type { Metadata } from "next";
import { Suspense } from "react";
import { PageKeysFoot, TopBar } from "@/components/app/top-bar";
import { WeekendBody, WeekendSkeleton } from "@/components/weekend/weekend-section";
import { WEEKEND_LIQUID_USD } from "@/lib/weekend/model";
import { pageMetadata } from "@/lib/share/metadata";
import "./weekend.css";

export const metadata: Metadata = pageMetadata({
  title: "Weekend Signal",
  description: "Tokenized stocks trade on Solana while Wall Street is closed. Their weekend move implies Monday's open, and we score it.",
  path: "/weekend",
});

export default function WeekendPage() {
  return (
    <>
      <TopBar
        title="Weekend Signal"
        info={
          <>
            <h4>Do weekend token moves call Monday&apos;s open?</h4>
            <p>
              Tokens keep trading on Solana after the <b>Friday close</b>. The most liquid token per company implies the open:{" "}
              <code>Friday close × token now ÷ token at Friday close</code>
            </p>
            <p>
              The forecast <b>locks</b> 15 minutes before the open, its SHA-256 hash goes into a Solana memo, and it is <b>scored</b> against the
              real open, next to always guessing up and assuming no move. Only companies with ${WEEKEND_LIQUID_USD / 1000}K of token liquidity
              count. Not financial advice.
            </p>
          </>
        }
      />
      <div className="wk">
        <Suspense fallback={<WeekendSkeleton />}>
          <WeekendBody />
        </Suspense>
      </div>
      <PageKeysFoot advice />
    </>
  );
}
