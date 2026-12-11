import { BellRing } from "lucide-react";
import { PageHeader } from "@/components/page-header";
import type { Metadata } from "next";
import { Suspense } from "react";
import { AlertsView, type AlertTokenOption } from "@/components/alerts/alerts-view";
import registry from "@/data/registry.json";
import type { Asset } from "@/lib/domain/types";

export const metadata: Metadata = {
  title: "Alerts",
  description: "Get a Telegram message when a tokenized stock trades away from the real price while the market is open, and the size can be filled.",
};

const options: AlertTokenOption[] = (registry as Asset[])
  .filter((asset) => asset.referenceSymbol !== null)
  .flatMap((asset) => asset.tokens.map((token) => ({ mint: token.mint, symbol: token.symbol, issuer: token.issuerName, ticker: asset.ticker, name: asset.name })));

export default function AlertsPage() {
  return (
    <>
      <PageHeader
        icon={BellRing}
        eyebrow="Alerts"
        title="Get pinged when a gap opens."
        description="A Telegram message when a tokenized stock trades away from the real price while the market is open, and only when the size you care about can actually be filled."
      />
      <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6">
        <Suspense>
          <AlertsView options={options} />
        </Suspense>
      </div>
    </>
  );
}
