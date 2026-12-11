"use client";

import Link from "next/link";
import { compactUsd, pct, isUp } from "@/components/app/fmt";
import { IssuerLogo } from "@/components/app/logo";
import { Roll } from "@/components/app/roll";
import type { SessionState } from "@/lib/domain/types";
import type { AssetTokenView } from "@/lib/queries/asset";
import { briefVerdict } from "./asset-logic";
import { Glyph } from "./glyphs";
import { useOpensIn } from "./use-opens-in";

interface AssetActionsProps {
  tokens: AssetTokenView[];
  head: AssetTokenView | null;
  hasReference: boolean;
  preIpo: boolean;
  session: SessionState | null;
  now: number;
}

export function tradeHref(mint: string): string {
  return `/trade/${encodeURIComponent(mint)}`;
}

export function GapRollPill({ gap, tradable, className }: { gap: number; tradable: boolean; className?: string }) {
  const up = isUp(gap);
  return (
    <span className={`gp ${up ? "up" : "down"}${tradable ? "" : " drift"}${className ? ` ${className}` : ""}`}>
      <span aria-hidden>{up ? "▲" : "▼"}</span> <Roll value={pct(gap)} />
      <span className="sr">{tradable ? ", tradable" : ", drift, not tradable"}</span>
    </span>
  );
}

export function AssetActions({ tokens, head, hasReference, preIpo, session, now }: AssetActionsProps) {
  const opensIn = useOpensIn(session, now);
  const priced = tokens.filter((token) => token.latest !== null);
  const view = head ? briefVerdict(head.latest) : null;

  return (
    <aside className="panel act" aria-labelledby="act-h">
      <div className="pn-h">
        <h2 id="act-h">{hasReference ? "Act on this gap" : "Trade"}</h2>
        <p>
          {!hasReference ? (
            preIpo ? (
              "Pre-IPO · no reference price"
            ) : (
              "No reference price"
            )
          ) : view?.tradable ? (
            "Tradable now"
          ) : (
            <>
              Not tradable
              {opensIn && (
                <>
                  {" "}
                  · opens in <Roll className="mono" value={opensIn} />
                </>
              )}
            </>
          )}
        </p>
      </div>
      {priced.length > 0 ? (
        <ul className="al" aria-label="Tokens for this asset">
          {priced.map((token) => {
            const latest = token.latest!;
            return (
              <li key={token.mint}>
                <Link href={tradeHref(token.mint)} className={token.mint === head?.mint ? "pri" : undefined}>
                  <IssuerLogo name={token.issuerName} size={26} />
                  <span>
                    <b>{token.issuerName}</b>
                    <em>
                      {token.symbol}
                      {latest.liquidityUsd !== null && (
                        <>
                          {" · "}
                          <Roll value={compactUsd(latest.liquidityUsd)} />
                        </>
                      )}
                    </em>
                  </span>
                  {latest.gapPct === null ? (
                    preIpo ? (
                      <span className="nref">Pre-IPO</span>
                    ) : (
                      <span className="na">–</span>
                    )
                  ) : (
                    <GapRollPill gap={latest.gapPct} tradable={briefVerdict(latest).tradable} />
                  )}
                </Link>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="na">No priced token yet</p>
      )}
      {head && (
        <>
          <Link className="btn pri" href={tradeHref(head.mint)}>
            Review trade for {head.symbol}
            <Glyph name="arrow" />
          </Link>
          <Link className="btn" href={`/alerts?mint=${encodeURIComponent(head.mint)}`}>
            <Glyph name="bell" />
            Alert me on Telegram
          </Link>
        </>
      )}
    </aside>
  );
}
