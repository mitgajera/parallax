import { PageKeysFoot, TopBar } from "@/components/app/top-bar";
import { MarketsSkeleton } from "@/components/board/board-section";
import { MARKETS_INFO } from "@/components/board/markets-info";
import "./markets.css";

export default function MarketsLoading() {
  return (
    <>
      <TopBar title="Markets" info={MARKETS_INFO} />
      <MarketsSkeleton />
      <PageKeysFoot />
    </>
  );
}
