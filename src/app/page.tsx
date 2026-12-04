import type { Metadata } from "next";
import { Suspense } from "react";
import { BoardBody, BoardSummary } from "@/components/board/board-section";
import { BoardSkeleton, SummarySkeleton } from "@/components/board/board-states";

export const metadata: Metadata = { title: "Board" };

export default function BoardPage({ searchParams }: PageProps<"/">) {
  return (
    <>
      <section className="hairline-grid border-b">
        <div className="mx-auto flex max-w-7xl flex-col gap-4 px-4 py-8 sm:px-6 sm:py-10">
          <h1 className="font-display-wide text-2xl font-semibold tracking-tight text-balance sm:text-3xl">
            See the gap between tokenized and real.
          </h1>
          <p className="max-w-prose text-sm text-muted-foreground sm:text-base">
            Parallax prices every tokenized stock on Solana against the real market, and only calls a gap tradable while that market is open.
          </p>
          <Suspense fallback={<SummarySkeleton />}>
            <BoardSummary />
          </Suspense>
        </div>
      </section>
      <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6">
        <Suspense fallback={<BoardSkeleton />}>
          <BoardBody searchParams={searchParams} />
        </Suspense>
      </div>
    </>
  );
}
