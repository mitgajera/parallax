"use client";

import { etTime, pct, usd, isUp } from "@/components/app/fmt";
import { IssuerLogo } from "@/components/app/logo";
import { Roll } from "@/components/app/roll";
import type { SessionState } from "@/lib/domain/types";
import type { AssetTokenView } from "@/lib/queries/asset";
import { briefVerdict, referenceSourceLabel } from "./asset-logic";
import { formatEtStamp } from "./history-logic";
import { useOpensIn } from "./use-opens-in";

interface AssetHeroProps {
  head: AssetTokenView | null;
  hasReference: boolean;
  preIpo: boolean;
  session: SessionState | null;
  now: number;
}

export function AssetHero({ head, hasReference, preIpo, session, now }: AssetHeroProps) {
  const opensIn = useOpensIn(session, now);
  const latest = head?.latest ?? null;

  if (!head || !latest) {
    return (
      <section className="hero" aria-label="Token vs real share">
        <div className="hc" style={{ gridColumn: "1 / -1" }}>
          <small>Gap</small>
          <b className="na">–</b>
          <span>Not recorded yet</span>
        </div>
      </section>
    );
  }

  const tokenCell = (label: string) => (
    <div className="hc">
      <small>
        <IssuerLogo name={head.issuerName} size={16} />
        {label} · {head.issuerName}
      </small>
      <b className="tokc">
        <Roll value={usd(latest.tokenPriceUsd)} />
      </b>
      <span>
        <span className="mono">{head.symbol}</span> · <Roll className="mono" value={`${etTime(latest.observedAt)} ET`} />
      </span>
    </div>
  );

  if (!hasReference) {
    return (
      <section className="hero two" aria-label="Token vs real share">
        {tokenCell("Token price")}
        <div className="hc">
          <small>Real share</small>
          <b className="na">–</b>
          <span>{preIpo ? "Pre-IPO · no listed share, no gap" : "No reference · no gap"}</span>
        </div>
      </section>
    );
  }

  const view = briefVerdict(latest);
  const gap = latest.gapPct;
  return (
    <section className="hero" aria-label="Token vs real share">
      <div className="hc">
        <small>Real share · {referenceSourceLabel(latest.referenceSource)}</small>
        {latest.referencePrice === null ? (
          <b className="na">–</b>
        ) : (
          <b>
            <Roll value={usd(latest.referencePrice)} />
          </b>
        )}
        <span>{latest.referenceObservedAt !== null ? <Roll className="mono" value={formatEtStamp(latest.referenceObservedAt)} /> : "No reference"}</span>
      </div>
      {tokenCell("Token per share")}
      <div className="hc g">
        <small>Gap · {view.tradable ? "tradable now" : "drift, not tradable"}</small>
        {gap === null ? (
          <b className="na">–</b>
        ) : (
          <b className={isUp(gap) ? "up" : "down"}>
            <span aria-hidden>{isUp(gap) ? "▲ " : "▼ "}</span>
            <Roll value={pct(gap)} />
          </b>
        )}
        <span>
          {view.detail}
          {!view.tradable && opensIn && (
            <>
              {" "}
              · opens in <Roll className="mono" value={opensIn} />
            </>
          )}
        </span>
      </div>
    </section>
  );
}
