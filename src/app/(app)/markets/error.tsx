"use client";

import { PageKeysFoot, TopBar } from "@/components/app/top-bar";
import { MarketsRetry } from "@/components/board/markets-retry";
import "./markets.css";

export default function MarketsError({ retry }: { error: unknown; retry: () => void }) {
  return (
    <>
      <TopBar title="Markets" />
      <div className="table mk-state" role="alert">
        <div className="empty">
          <b>Markets failed to load.</b>
          <span>Something went wrong while drawing this page. Try again in a moment.</span>
          <MarketsRetry onRetry={retry} />
        </div>
      </div>
      <PageKeysFoot />
    </>
  );
}
