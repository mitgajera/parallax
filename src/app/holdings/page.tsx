import type { Metadata } from "next";
import { HoldingsView } from "@/components/holdings/holdings-view";

export const metadata: Metadata = {
  title: "Holdings",
  description: "See any Solana wallet's tokenized stocks at token price and at the real price, and catch lookalike impostor tokens.",
};

export default function HoldingsPage() {
  return (
    <>
      <section className="hairline-grid border-b">
        <div className="mx-auto flex max-w-7xl flex-col gap-3 px-4 py-8 sm:px-6 sm:py-10">
          <h1 className="font-display-wide text-2xl font-semibold tracking-tight text-balance sm:text-3xl">Holdings</h1>
          <p className="max-w-prose text-sm text-muted-foreground sm:text-base">
            Your tokenized stocks at the token price and at the real price, and the premium or discount you are carrying. Every token is checked
            against the verified mints, so lookalike impostors get flagged.
          </p>
        </div>
      </section>
      <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6">
        <HoldingsView />
      </div>
    </>
  );
}
