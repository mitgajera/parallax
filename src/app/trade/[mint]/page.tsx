import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { DriftNote } from "@/components/trade/drift-note";
import { findTradeListing } from "@/components/trade/registry-lookup";
import { TradeHeader } from "@/components/trade/trade-header";
import { TradeSkeleton } from "@/components/trade/trade-skeleton";
import { TradeTicket } from "@/components/trade/trade-ticket";
import { parseTicketParams } from "@/components/trade/ticket-model";
import registry from "@/data/registry.json";
import type { Asset } from "@/lib/domain/types";

const ASSETS = registry as Asset[];

export async function generateMetadata({ params }: PageProps<"/trade/[mint]">): Promise<Metadata> {
  const { mint } = await params;
  const listing = findTradeListing(ASSETS, mint);
  if (!listing) return { title: "Token not found" };
  return {
    title: `Trade ${listing.token.symbol}`,
    description: `Quote and swap ${listing.token.symbol} (${listing.assetName}, ${listing.token.issuerName}) on Solana, with paper mode and a clear receipt before you sign.`,
  };
}

async function TradeContent({ params, searchParams }: Pick<PageProps<"/trade/[mint]">, "params" | "searchParams">) {
  const [{ mint }, query] = await Promise.all([params, searchParams]);
  const listing = findTradeListing(ASSETS, mint);
  if (!listing) notFound();

  return (
    <div className="flex flex-col gap-6">
      <TradeHeader listing={listing} />
      <Suspense fallback={null}>
        <DriftNote rwaId={listing.rwaId} mint={listing.token.mint} />
      </Suspense>
      <TradeTicket key={listing.token.mint} mint={listing.token.mint} tokenSymbol={listing.token.symbol} defaults={parseTicketParams(query)} />
    </div>
  );
}

export default function TradePage({ params, searchParams }: PageProps<"/trade/[mint]">) {
  return (
    <div className="mx-auto w-full max-w-7xl px-4 py-6 sm:px-6 sm:py-8">
      <Suspense fallback={<TradeSkeleton />}>
        <TradeContent params={params} searchParams={searchParams} />
      </Suspense>
    </div>
  );
}
