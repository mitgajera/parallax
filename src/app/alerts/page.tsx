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
      <section className="hairline-grid border-b">
        <div className="mx-auto flex max-w-7xl flex-col gap-3 px-4 py-8 sm:px-6 sm:py-10">
          <h1 className="font-display-wide text-2xl font-semibold tracking-tight text-balance sm:text-3xl">Alerts</h1>
          <p className="max-w-prose text-sm text-muted-foreground sm:text-base">
            Get a Telegram message when a tokenized stock trades away from the real price while the market is open, and only when the size you care about
            can actually be filled.
          </p>
        </div>
      </section>
      <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6">
        <Suspense>
          <AlertsView options={options} />
        </Suspense>
      </div>
    </>
  );
}
