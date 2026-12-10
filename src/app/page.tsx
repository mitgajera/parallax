import type { Metadata } from "next";
import { Suspense } from "react";
import { BoardBody } from "@/components/board/board-section";
import { BoardSkeleton } from "@/components/board/board-states";
import { LandingHero } from "@/components/hero/landing-hero";

export const metadata: Metadata = { title: "Board" };

export default function BoardPage({ searchParams }: PageProps<"/">) {
  return (
    <>
      <LandingHero />
      <div id="board" className="mx-auto max-w-7xl scroll-mt-20 px-4 py-10 sm:px-6">
        <Suspense fallback={<BoardSkeleton />}>
          <BoardBody searchParams={searchParams} />
        </Suspense>
      </div>
    </>
  );
}
