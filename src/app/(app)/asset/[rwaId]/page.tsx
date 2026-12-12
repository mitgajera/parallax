import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { PageKeysFoot, TopBar } from "@/components/app/top-bar";
import { ASSET_INFO } from "@/components/asset/asset-info";
import { AssetLoadError } from "@/components/asset/asset-load-error";
import { AssetSkeleton } from "@/components/asset/asset-skeleton";
import { AssetView } from "@/components/asset/asset-view";
import { loadAssetPage } from "@/lib/queries/load-asset";
import { pageMetadata } from "@/lib/share/metadata";
import "./asset.css";

const CRUMBS = [["Markets", "/markets"]] as const;

export async function generateMetadata({ params }: PageProps<"/asset/[rwaId]">): Promise<Metadata> {
  const { rwaId } = await params;
  await connection();
  const result = await loadAssetPage(rwaId);
  if (result.status === "not_found") return { title: "Asset not found" };
  if (result.status === "error") return { title: "Asset" };
  const { ticker, name } = result.data.asset;
  return pageMetadata({
    title: `${ticker} ${name}`,
    description: `${name} (${ticker}) tokenized on Solana, priced against the real share: gap, drift and every issuer side by side.`,
    path: `/asset/${encodeURIComponent(rwaId)}`,
  });
}

async function AssetContent({ params }: { params: PageProps<"/asset/[rwaId]">["params"] }) {
  const { rwaId } = await params;
  await connection();
  const result = await loadAssetPage(rwaId);
  if (result.status === "not_found") notFound();
  if (result.status === "error") {
    return (
      <>
        <TopBar title="Asset" crumbs={CRUMBS} />
        <AssetLoadError
          retry={
            <a className="btn pri" href={`/asset/${encodeURIComponent(rwaId)}`}>
              Try again
            </a>
          }
        />
      </>
    );
  }
  return (
    <>
      <TopBar title={result.data.asset.name} crumbs={CRUMBS} info={ASSET_INFO} />
      <AssetView data={result.data} />
    </>
  );
}

export default function AssetPage({ params }: PageProps<"/asset/[rwaId]">) {
  return (
    <>
      <Suspense
        fallback={
          <>
            <TopBar title="Asset" crumbs={CRUMBS} />
            <AssetSkeleton />
          </>
        }
      >
        <AssetContent params={params} />
      </Suspense>
      <PageKeysFoot sources={["coingecko", "finnhub", "jupiter"]} />
    </>
  );
}
