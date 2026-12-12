import type { Metadata } from "next";
import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { PageKeysFoot, TopBar } from "@/components/app/top-bar";
import { isPreIpo } from "@/components/asset/asset-logic";
import type { SparkPoint } from "@/components/trade/drift-note";
import { findTradeListing } from "@/components/trade/registry-lookup";
import { tradeTokens } from "@/components/trade/trade-data";
import { TRADE_INFO } from "@/components/trade/trade-info";
import { TradeHeader } from "@/components/trade/trade-header";
import { TradeSkeleton } from "@/components/trade/trade-skeleton";
import { TradeTicket } from "@/components/trade/trade-ticket";
import { parseTicketParams } from "@/components/trade/ticket-model";
import registry from "@/data/registry.json";
import type { Asset } from "@/lib/domain/types";
import { eligibilityFromHeaders } from "@/lib/geo";
import type { GapPoint } from "@/lib/queries/asset";
import { loadAssetPage } from "@/lib/queries/load-asset";
import { pageMetadata } from "@/lib/share/metadata";
import "./trade.css";

const ASSETS = registry as Asset[];
const SPARK_BUCKET_MS = 20 * 60_000;

function sparkFor(history: GapPoint[], mint: string): SparkPoint[] {
  const buckets = new Map<number, SparkPoint>();
  for (const point of history) {
    if (point.mint !== mint) continue;
    buckets.set(Math.floor(point.t / SPARK_BUCKET_MS), { t: point.t, gap: point.gapPct, open: point.session === "open" });
  }
  return [...buckets.values()];
}

export async function generateMetadata({ params }: PageProps<"/trade/[mint]">): Promise<Metadata> {
  const { mint } = await params;
  const listing = findTradeListing(ASSETS, mint);
  if (!listing) return { title: "Token not found" };
  return pageMetadata({
    title: `Trade ${listing.token.symbol}`,
    description: `Quote and swap ${listing.token.symbol} (${listing.assetName}, ${listing.token.issuerName}) on Solana, with paper mode and a clear receipt before you sign.`,
    path: `/trade/${encodeURIComponent(listing.token.mint)}`,
  });
}

async function TradeContent({ params, searchParams }: Pick<PageProps<"/trade/[mint]">, "params" | "searchParams">) {
  const [{ mint }, query] = await Promise.all([params, searchParams]);
  const listing = findTradeListing(ASSETS, mint);
  if (!listing) notFound();
  await connection();
  const [loaded, requestHeaders] = await Promise.all([loadAssetPage(listing.rwaId), headers()]);
  const eligibility = eligibilityFromHeaders(requestHeaders);
  const data = loaded.status === "ok" ? loaded.data : null;
  const tokens = tradeTokens(
    ASSETS.find((asset) => asset.rwaId === listing.rwaId),
    data?.tokens ?? null,
  );
  const current = tokens.find((token) => token.mint === listing.token.mint) ?? {
    mint: listing.token.mint,
    symbol: listing.token.symbol,
    issuerName: listing.token.issuerName,
    latest: null,
  };
  const preIpo = isPreIpo(listing.rwaId);

  return (
    <>
      <TopBar
        title="Trade"
        crumbs={[
          ["Markets", "/markets"],
          [listing.assetName, `/asset/${encodeURIComponent(listing.rwaId)}`],
        ]}
        info={TRADE_INFO}
      />
      <div className="td">
        <TradeHeader listing={listing} preIpo={preIpo} />
        <div className="wrap">
          <TradeTicket
            key={listing.token.mint}
            mint={listing.token.mint}
            tokenSymbol={listing.token.symbol}
            defaults={parseTicketParams(query)}
            tokens={tokens}
            current={current}
            assetName={listing.assetName}
            preIpo={preIpo}
            rwaId={listing.rwaId}
            eligibility={eligibility}
            market={{
              available: data !== null,
              session: data?.session ?? null,
              now: data?.now ?? 0,
              marketName: listing.assetClass === "commodity" ? "Market" : "NYSE",
              spark: data ? sparkFor(data.history, listing.token.mint) : [],
            }}
          />
        </div>
      </div>
    </>
  );
}

export default function TradePage({ params, searchParams }: PageProps<"/trade/[mint]">) {
  return (
    <>
      <Suspense
        fallback={
          <>
            <TopBar title="Trade" crumbs={[["Markets", "/markets"]]} />
            <TradeSkeleton />
          </>
        }
      >
        <TradeContent params={params} searchParams={searchParams} />
      </Suspense>
      <PageKeysFoot sources={["coingecko", "jupiter", "finnhub"]} advice />
    </>
  );
}
