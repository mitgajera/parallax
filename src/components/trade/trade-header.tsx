import Link from "next/link";
import { IssuerLogo, Logo } from "@/components/app/logo";
import { Glyph } from "@/components/asset/glyphs";
import { shortMint } from "@/lib/format";
import { imageForAsset } from "@/lib/token-images";
import { ShareMenu } from "@/components/share/share-menu";
import type { TradeListing } from "./registry-lookup";

export function TradeHeader({ listing, preIpo }: { listing: TradeListing; preIpo: boolean }) {
  const { token } = listing;
  const overview = preIpo ? "Overview" : "Gap history";
  return (
    <section className="ah" aria-label={`${listing.assetName} ${token.symbol}`}>
      <div className="ah-l">
        <span className="lw">
          <Logo ticker={listing.ticker} image={imageForAsset(listing.rwaId)} size={36} />
          <IssuerLogo name={token.issuerName} size={18} />
        </span>
        <div>
          <h2>
            {listing.assetName}
            <em>{token.symbol}</em>
          </h2>
          <p>
            {token.issuerName} ·{" "}
            <span className="mono" title={token.mint}>
              {shortMint(token.mint)}
            </span>
          </p>
        </div>
      </div>
      <div className="ah-r">
        <ShareMenu symbol={token.symbol} mint={preIpo ? null : token.mint} label={`${listing.assetName} (${token.symbol})`} />
        <Link className="lk" href={`/asset/${encodeURIComponent(listing.rwaId)}`} aria-label={overview}>
          <Glyph name="hist" />
          <span className="t">{overview}</span>
        </Link>
        <a
          className="lk"
          href={`https://solscan.io/token/${encodeURIComponent(token.mint)}`}
          target="_blank"
          rel="noopener noreferrer"
          aria-label="Token on Solscan (opens in a new tab)"
        >
          <span className="t">Solscan</span>
          <Glyph name="ext" />
        </a>
      </div>
    </section>
  );
}
