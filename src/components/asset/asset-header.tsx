import { TokenLogo } from "@/components/token-logo";
import { imageForAsset } from "@/lib/token-images";
import { ArrowLeft } from "lucide-react";
import Link from "next/link";
import { SessionBadge } from "@/components/session-badge";
import { ShareActions } from "@/components/share-actions";
import type { AssetClass, SessionState } from "@/lib/domain/types";
import type { AssetSummary } from "@/lib/queries/asset";
import { assetClassLabel } from "./asset-logic";

function marketName(assetClass: AssetClass): string {
  return assetClass === "commodity" ? "Spot market" : "US stocks";
}

export function AssetHeader({ asset, session, now }: { asset: AssetSummary; session: SessionState | null; now: number }) {
  return (
    <header className="flex flex-col gap-4">
      <Link
        href="/markets"
        className="inline-flex h-10 w-fit items-center gap-1.5 rounded-md text-sm text-muted-foreground transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
      >
        <ArrowLeft aria-hidden className="size-4" />
        Markets
      </Link>
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div className="flex min-w-0 items-center gap-4">
          <TokenLogo src={imageForAsset(asset.rwaId)} ticker={asset.ticker} size={56} className="rise-in" />
          <div className="flex min-w-0 flex-col gap-1">
          <h1 className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
            <span className="text-4xl font-semibold tracking-[-0.045em] sm:text-5xl">{asset.ticker}</span>
            <span className="text-lg text-muted-foreground">{asset.name}</span>
          </h1>
          <p className="text-sm text-muted-foreground">
            {assetClassLabel(asset.assetClass)}
            <span aria-hidden> · </span>
            {asset.referenceSymbol ? (
              <>
                Reference <span className="num text-foreground">{asset.referenceSymbol}</span>
              </>
            ) : (
              "No reference symbol"
            )}
          </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2 sm:justify-end">
          {session ? (
            <SessionBadge market={marketName(asset.assetClass)} serverNow={now} className={asset.assetClass === "commodity" ? "w-fit" : "w-fit xl:hidden"} {...session} />
          ) : (
            <span className="text-xs text-muted-foreground">Market status unavailable</span>
          )}
          <ShareActions
            path={`/asset/${encodeURIComponent(asset.rwaId)}`}
            text={`${asset.ticker} tokenized on Solana vs the real price, live on Parallax`}
            fileName={`parallax-${asset.ticker.toLowerCase()}`}
          />
        </div>
      </div>
    </header>
  );
}
