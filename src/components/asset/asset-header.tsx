"use client";

import { useState } from "react";
import { Logo } from "@/components/app/logo";
import { Roll } from "@/components/app/roll";
import { toast } from "@/components/app/toast";
import { ShareMenu } from "@/components/share/share-menu";
import { useWatchlist } from "@/components/watchlist";
import type { AssetSummary } from "@/lib/queries/asset";
import { imageForAsset } from "@/lib/token-images";
import { assetClassLabel } from "./asset-logic";
import { Glyph } from "./glyphs";

export function AssetHeader({ asset, tokenCount, blink }: { asset: AssetSummary; tokenCount: number; blink: { mint: string; symbol: string } | null }) {
  const { items, toggle } = useWatchlist();
  const starred = items.has(asset.rwaId);
  const [pops, setPops] = useState(0);
  const showRef = asset.referenceSymbol && asset.referenceSymbol !== asset.ticker;

  function star() {
    toggle(asset.rwaId);
    if (!starred) setPops((n) => n + 1);
    toast(starred ? `Removed ${asset.name} from your watchlist` : `Added ${asset.name} to your watchlist`);
  }

  return (
    <section className="ah" aria-label={`${asset.name} summary`}>
      <div className="ah-l">
        <Logo ticker={asset.ticker} image={imageForAsset(asset.rwaId)} size={36} />
        <div>
          <h2>
            {asset.name}
            <em>{asset.ticker}</em>
          </h2>
          <p>
            {assetClassLabel(asset.assetClass)}
            {showRef && (
              <span className="ref">
                {" "}
                · ref <span className="mono">{asset.referenceSymbol}</span>
              </span>
            )}{" "}
            · <Roll className="mono" value={String(tokenCount)} /> {tokenCount === 1 ? "token" : "tokens"}
          </p>
        </div>
      </div>
      <div className="ah-r">
        <ShareMenu symbol={asset.ticker} mint={blink?.mint ?? null} label={`${asset.name} (${asset.ticker})`} />
        <button
          type="button"
          className={`ib star${starred ? " on" : ""}${pops > 0 ? " bump" : ""}`}
          aria-label={`Star ${asset.name}`}
          aria-pressed={starred}
          onClick={star}
        >
          <Glyph key={pops} name="star" />
        </button>
      </div>
    </section>
  );
}
