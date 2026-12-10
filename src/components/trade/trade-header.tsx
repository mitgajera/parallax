import { TokenLogo } from "@/components/token-logo";
import { imageForMint } from "@/lib/token-images";
import { ArrowLeft, ExternalLink } from "lucide-react";
import Link from "next/link";
import { shortMint } from "@/lib/format";
import type { TradeListing } from "./registry-lookup";

const LINK_CLASS =
  "inline-flex min-h-10 items-center gap-1.5 rounded-sm text-sm text-muted-foreground hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none";

export function TradeHeader({ listing }: { listing: TradeListing }) {
  return (
    <header className="flex flex-col gap-3">
      <Link href="/opportunities" className={`${LINK_CLASS} self-start`}>
        <ArrowLeft aria-hidden className="size-4" />
        Opportunities
      </Link>
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div className="flex min-w-0 items-center gap-4">
          <TokenLogo src={imageForMint(listing.token.mint)} ticker={listing.token.symbol} size={48} />
          <div className="flex min-w-0 flex-col gap-1">
          <h1 className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
            <span className="num text-3xl font-medium tracking-tight">{listing.ticker}</span>
            <span className="text-lg text-muted-foreground">{listing.assetName}</span>
          </h1>
          <p className="text-sm text-muted-foreground">
            {listing.token.issuerName} · <span className="num text-foreground">{listing.token.symbol}</span> ·{" "}
            <span className="num" title={listing.token.mint}>
              mint {shortMint(listing.token.mint)}
            </span>
          </p>
          </div>
        </div>
        <div className="flex flex-wrap gap-x-4">
          <Link href={`/asset/${encodeURIComponent(listing.rwaId)}`} className={LINK_CLASS}>
            Gap history
          </Link>
          <a
            href={`https://solscan.io/token/${encodeURIComponent(listing.token.mint)}`}
            target="_blank"
            rel="noopener noreferrer"
            className={LINK_CLASS}
          >
            Token on Solscan
            <ExternalLink aria-hidden className="size-3.5" />
          </a>
        </div>
      </div>
    </header>
  );
}
