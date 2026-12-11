"use client";

import Link from "next/link";
import type { CSSProperties } from "react";
import { compactUsd, etTime, usd } from "@/components/app/fmt";
import { IssuerLogo } from "@/components/app/logo";
import { Roll } from "@/components/app/roll";
import { toast } from "@/components/app/toast";
import { shortMint } from "@/lib/format";
import type { AssetTokenView } from "@/lib/queries/asset";
import { GapRollPill, tradeHref } from "./asset-actions";
import { briefVerdict, formatMultiplier, lineupHighlights } from "./asset-logic";
import { Glyph } from "./glyphs";

function copyMint(mint: string) {
  if (!navigator.clipboard) return toast("Copy is blocked in this browser");
  navigator.clipboard.writeText(mint).then(
    () => toast("Mint address copied"),
    () => toast("Copy is blocked in this browser"),
  );
}

export function IssuerTable({ tokens, hasReference, preIpo }: { tokens: AssetTokenView[]; hasReference: boolean; preIpo: boolean }) {
  const { cheapestMint, deepestMint } = lineupHighlights(tokens);
  const na = <span className="na">–</span>;

  return (
    <section className="panel" aria-labelledby="tok-h">
      <div className="tt-h">
        <h2 id="tok-h">Every issuer</h2>
        <p>
          {tokens.length} {tokens.length === 1 ? "token" : "tokens"} on Solana
        </p>
      </div>
      <div className="tr thd" aria-hidden>
        <span>Issuer</span>
        <span className="r c-per">{hasReference ? "Token per share" : "Token price"}</span>
        <span className="r c-mul">Multiplier</span>
        <span className="r">Gap</span>
        <span className="r c-liq">Liquidity</span>
        <span className="r c-seen">Last seen</span>
        <span />
      </div>
      <ul className="trows" aria-label="Tokens by issuer">
        {tokens.map((token, index) => {
          const latest = token.latest;
          const view = briefVerdict(latest);
          const id = (
            <span className="ti">
              <IssuerLogo name={token.issuerName} size={30} />
              <span>
                <b>
                  {token.issuerName}
                  <small>{token.symbol}</small>
                  {token.mint === cheapestMint && <span className="tag">Cheapest</span>}
                  {token.mint === deepestMint && <span className="tag">Deepest</span>}
                </b>
                <span className="meta">
                  <span className="mint" title={token.mint}>
                    {shortMint(token.mint)}
                  </span>
                  <button type="button" aria-label={`Copy ${token.issuerName} mint address`} onClick={() => copyMint(token.mint)}>
                    <Glyph name="copy" />
                  </button>
                  <a
                    href={`https://solscan.io/token/${encodeURIComponent(token.mint)}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    aria-label={`View ${token.issuerName} mint on Solscan (opens in a new tab)`}
                  >
                    <Glyph name="ext" />
                  </a>
                </span>
              </span>
            </span>
          );
          const style = { "--i": index } as CSSProperties;
          if (!latest) {
            return (
              <li key={token.mint} className="tr trow" style={style}>
                {id}
                <span className="nr">Not recorded yet</span>
                <span className="r">
                  <span className="trade off" aria-disabled="true">
                    <span className="tl">Trade</span>
                    <Glyph name="arrow" />
                  </span>
                </span>
              </li>
            );
          }
          return (
            <li key={token.mint} className="tr trow" style={style}>
              {id}
              <span className="r mono per c-per">
                <Roll value={usd(latest.tokenPriceUsd)} />
              </span>
              <span className="r mono dim c-mul">{latest.multiplier === null ? na : <Roll value={formatMultiplier(latest.multiplier)} />}</span>
              <span className="r" title={`${view.label} · ${view.detail}`}>
                {latest.gapPct === null ? <span className="nref">{preIpo ? "Pre-IPO" : "No reference"}</span> : <GapRollPill gap={latest.gapPct} tradable={view.tradable} />}
              </span>
              <span className="r mono dim c-liq">{latest.liquidityUsd === null ? na : <Roll value={compactUsd(latest.liquidityUsd)} />}</span>
              <span className="r mono dim c-seen">
                <Roll value={`${etTime(latest.observedAt)} ET`} />
              </span>
              <span className="r">
                <Link className="trade" href={tradeHref(token.mint)} aria-label={`Trade ${token.symbol} from ${token.issuerName}`}>
                  <span className="tl">Trade</span>
                  <Glyph name="arrow" />
                </Link>
              </span>
            </li>
          );
        })}
      </ul>
      {tokens.length === 0 && <p className="nochart">No verified Solana tokens are registered for this asset.</p>}
    </section>
  );
}
