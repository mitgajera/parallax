import type { Metadata } from "next";
import { connection } from "next/server";
import { Suspense } from "react";
import { compactUsd } from "@/components/app/fmt";
import { PageKeysFoot, TopBar } from "@/components/app/top-bar";
import { IssuersBoard, IssuersRetry } from "@/components/issuers/issuers-board";
import { IssuersSkeleton } from "@/components/issuers/issuers-skeleton";
import { COST_PROBE_SIZE_USD, ISSUER_WINDOW_DAYS, MIN_TRACKING_LIQUIDITY_USD, MIN_TRACKING_SAMPLES } from "@/lib/issuers/model";
import { loadIssuerTracking } from "@/lib/queries/load-issuers";
import { imageForAsset } from "@/lib/token-images";
import { pageMetadata } from "@/lib/share/metadata";
import "./issuers.css";

export const metadata: Metadata = pageMetadata({
  title: "Issuer Tracking Score",
  description: "Which tokenized stock issuers track the real price best on Solana, scored from our own open-market snapshots.",
  path: "/issuers",
});

const INFO = (
  <>
    <h4>How the tracking score works</h4>
    <ul>
      <li>
        <b>Token score</b> is <code>100 − 100 × avg(median, p90)</code> of the absolute gap in %, market open only, over the last {ISSUER_WINDOW_DAYS} days. A
        0.5% error scores 50.
      </li>
      <li>
        <b>Issuer score</b> averages its ranked tokens: {MIN_TRACKING_SAMPLES}+ samples and {compactUsd(MIN_TRACKING_LIQUIDITY_USD)} median liquidity.{" "}
        <b>Bias</b> is the median token&apos;s mean signed gap.
      </li>
      <li>
        <b>Round trip</b> is entry plus exit on Jupiter quotes at {compactUsd(COST_PROBE_SIZE_USD)}. <b>Head to head</b> counts shared stocks won by the
        tighter tracker.
      </li>
      <li>Coingecko token prices vs Finnhub, from Parallax snapshots. Updates every 10 minutes.</li>
    </ul>
  </>
);

async function IssuersContent() {
  await connection();
  const load = await loadIssuerTracking();
  if (load.status !== "ok") {
    return (
      <div className="table">
        <div className="empty" role="alert">
          <b className="down">Couldn&apos;t load the issuer scores</b>
          <span>The database did not respond. This is usually brief.</span>
          <div>
            <IssuersRetry />
          </div>
        </div>
      </div>
    );
  }
  const images: Record<string, string | null> = {};
  for (const issuer of load.issuers) for (const token of issuer.tokens) images[token.rwaId] ??= imageForAsset(token.rwaId);
  return <IssuersBoard issuers={load.issuers} from={load.from} to={load.to} samples={load.samples} images={images} />;
}

export default function IssuersPage() {
  return (
    <>
      <TopBar title="Issuers" info={INFO} />
      <div className="s-iss">
        <Suspense fallback={<IssuersSkeleton />}>
          <IssuersContent />
        </Suspense>
      </div>
      <PageKeysFoot sources={["coingecko", "finnhub", "jupiter"]} />
    </>
  );
}
