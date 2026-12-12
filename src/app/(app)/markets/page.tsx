import type { Metadata } from "next";
import { Suspense } from "react";
import { PageKeysFoot, TopBar } from "@/components/app/top-bar";
import { MarketsBody, MarketsSkeleton } from "@/components/board/board-section";
import { MARKETS_INFO } from "@/components/board/markets-info";
import { pageMetadata } from "@/lib/share/metadata";
import "./markets.css";

export const metadata: Metadata = pageMetadata({
  title: "Markets",
  description: "Every tokenized stock on Solana against its real price, grouped by company, with each issuer compared.",
  path: "/markets",
});

export default function MarketsPage({ searchParams }: PageProps<"/markets">) {
  return (
    <>
      <TopBar title="Markets" info={MARKETS_INFO} />
      <Suspense fallback={<MarketsSkeleton />}>
        <MarketsBody searchParams={searchParams} />
      </Suspense>
      <PageKeysFoot />
    </>
  );
}
