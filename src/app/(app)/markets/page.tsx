import { LayoutGrid } from "lucide-react";
import type { Metadata } from "next";
import { Suspense } from "react";
import { BoardBody, BoardSummary } from "@/components/board/board-section";
import { BoardSkeleton } from "@/components/board/board-states";
import { PageHeader } from "@/components/page-header";

export const metadata: Metadata = {
  title: "Markets",
  description: "Every tokenized stock on Solana against its real price, grouped by company, with each issuer compared.",
};

export default function MarketsPage({ searchParams }: PageProps<"/markets">) {
  return (
    <>
      <PageHeader
        icon={LayoutGrid}
        eyebrow="Markets"
        title="Every tokenized stock, priced against the real one."
        description="Grouped by company. Each issuer's token is compared to the real share, and a gap only counts as tradable while the real market is open."
        aside={
          <Suspense fallback={<span aria-hidden className="shimmer block h-8 w-72 rounded-full" />}>
            <BoardSummary />
          </Suspense>
        }
      />
      <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 sm:py-10">
        <Suspense fallback={<BoardSkeleton />}>
          <BoardBody searchParams={searchParams} />
        </Suspense>
      </div>
    </>
  );
}
