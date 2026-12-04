import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { AssetLoadError } from "@/components/asset/asset-load-error";
import { AssetSkeleton } from "@/components/asset/asset-skeleton";
import { AssetView } from "@/components/asset/asset-view";
import { loadAssetPage } from "@/lib/queries/load-asset";

export async function generateMetadata({ params }: PageProps<"/asset/[rwaId]">): Promise<Metadata> {
  const { rwaId } = await params;
  await connection();
  const result = await loadAssetPage(rwaId);
  if (result.status === "not_found") return { title: "Asset not found" };
  if (result.status === "error") return { title: "Asset" };
  const { ticker, name } = result.data.asset;
  return {
    title: `${ticker} ${name}`,
    description: `${name} (${ticker}) tokenized on Solana, priced against the real market: gap, drift and every issuer side by side.`,
  };
}

async function AssetContent({ params }: { params: PageProps<"/asset/[rwaId]">["params"] }) {
  const { rwaId } = await params;
  await connection();
  const result = await loadAssetPage(rwaId);
  if (result.status === "not_found") notFound();
  if (result.status === "error") return <AssetLoadError retryHref={`/asset/${encodeURIComponent(rwaId)}`} />;
  return <AssetView data={result.data} />;
}

export default function AssetPage({ params }: PageProps<"/asset/[rwaId]">) {
  return (
    <div className="mx-auto w-full max-w-7xl px-4 py-6 sm:px-6 sm:py-8">
      <Suspense fallback={<AssetSkeleton />}>
        <AssetContent params={params} />
      </Suspense>
    </div>
  );
}
