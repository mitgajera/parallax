import { BriefcaseBusiness } from "lucide-react";
import { PageHeader } from "@/components/page-header";
import type { Metadata } from "next";
import { HoldingsView } from "@/components/holdings/holdings-view";

export const metadata: Metadata = {
  title: "Holdings",
  description: "See any Solana wallet's tokenized stocks at token price and at the real price, and catch lookalike impostor tokens.",
};

export default function HoldingsPage() {
  return (
    <>
      <PageHeader
        icon={BriefcaseBusiness}
        eyebrow="Holdings"
        title="What your tokenized stocks are really worth."
        description="Any Solana wallet, valued at the token price and at the real price, with the premium or discount you are carrying. Every token is checked against the verified mints, so lookalike impostors get flagged."
      />
      <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6">
        <HoldingsView />
      </div>
    </>
  );
}
