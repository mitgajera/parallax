"use client";

import { compactUsd, etTime, usd } from "@/components/app/fmt";
import { Roll } from "@/components/app/roll";
import { toast } from "@/components/app/toast";
import { formatMultiplier, referenceSourceLabel } from "@/components/asset/asset-logic";
import { Glyph } from "@/components/asset/glyphs";
import { formatEtStamp } from "@/components/asset/history-logic";
import { shortMint } from "@/lib/format";
import type { TradeToken } from "./trade-data";

export function TradeContext({ token }: { token: TradeToken }) {
  const latest = token.latest;
  const na = <span className="na">–</span>;
  const reference = latest?.referencePrice ?? null;
  const closed = latest !== null && latest.session !== "open";

  function copy() {
    if (!navigator.clipboard) return toast("Copy is blocked in this browser");
    navigator.clipboard.writeText(token.mint).then(
      () => toast("Mint address copied"),
      () => toast("Copy is blocked in this browser"),
    );
  }

  return (
    <section className="panel st" aria-label="What you are trading">
      <dl className="stg">
        <div>
          <dt>Real share</dt>
          <dd className="mono">{reference === null ? na : <Roll value={usd(reference)} />}</dd>
          <dd className="cap">
            {reference === null ? (
              "Unavailable"
            ) : (
              <>
                {closed ? "Last close" : referenceSourceLabel(latest?.referenceSource ?? null)}
                {latest?.referenceObservedAt != null && (
                  <>
                    {" · "}
                    <Roll value={formatEtStamp(latest.referenceObservedAt)} />
                  </>
                )}
              </>
            )}
          </dd>
        </div>
        <div>
          <dt>{latest?.gapPct == null ? "Token price" : "Token per share"}</dt>
          <dd className="mono tokc">{latest ? <Roll value={usd(latest.tokenPriceUsd)} /> : na}</dd>
          <dd className="cap">{latest ? <Roll value={`${etTime(latest.observedAt)} ET`} /> : "Not recorded"}</dd>
        </div>
        <div>
          <dt>Liquidity</dt>
          <dd className="mono">{latest?.liquidityUsd == null ? na : <Roll value={compactUsd(latest.liquidityUsd)} />}</dd>
          <dd className="cap">Onchain pools</dd>
        </div>
        <div>
          <dt>Multiplier</dt>
          <dd className="mono">{latest?.multiplier == null ? na : <Roll value={formatMultiplier(latest.multiplier)} />}</dd>
          <dd className="cap">{latest?.multiplier == null ? "Not reported" : "Active"}</dd>
        </div>
      </dl>
      <div className="mint">
        <span className="mint-l">
          <Glyph name="check" />
          Verified mint
        </span>
        <span className="mono" title={token.mint}>
          {shortMint(token.mint)}
        </span>
        <button type="button" aria-label="Copy mint address" onClick={copy}>
          <Glyph name="copy" />
        </button>
        <a
          href={`https://solscan.io/token/${encodeURIComponent(token.mint)}`}
          target="_blank"
          rel="noopener noreferrer"
          aria-label="Mint on Solscan (opens in a new tab)"
        >
          <Glyph name="ext" />
        </a>
      </div>
    </section>
  );
}
