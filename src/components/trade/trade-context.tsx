"use client";

import { compactUsd, etTime, usd } from "@/components/app/fmt";
import { Roll } from "@/components/app/roll";
import { toast } from "@/components/app/toast";
import { GapRollPill } from "@/components/asset/asset-actions";
import { briefVerdict, formatMultiplier, referenceSourceLabel } from "@/components/asset/asset-logic";
import { Glyph } from "@/components/asset/glyphs";
import { formatEtStamp } from "@/components/asset/history-logic";
import { shortMint } from "@/lib/format";
import type { TradeToken } from "./trade-data";

export function TradeContext({ token }: { token: TradeToken }) {
  const latest = token.latest;
  const view = briefVerdict(latest);
  const na = <span className="na">–</span>;

  function copy() {
    if (!navigator.clipboard) return toast("Copy is blocked in this browser");
    navigator.clipboard.writeText(token.mint).then(
      () => toast("Mint address copied"),
      () => toast("Copy is blocked in this browser"),
    );
  }

  return (
    <section className="panel cx2" aria-labelledby="ctxH">
      <h2 id="ctxH">What you are trading</h2>
      <dl className="kv">
        <dt>Real share</dt>
        <dd>
          {latest?.referencePrice == null ? na : <Roll value={usd(latest.referencePrice)} />}
          <small>
            {latest?.referenceObservedAt != null ? (
              <>
                <span className="say">{referenceSourceLabel(latest.referenceSource)}</span> · <Roll value={formatEtStamp(latest.referenceObservedAt)} />
              </>
            ) : (
              <span className="say">No reference</span>
            )}
          </small>
        </dd>
        <dt>{latest?.gapPct == null ? "Token price" : "Token per share"}</dt>
        <dd className="tokc">
          {latest ? <Roll value={usd(latest.tokenPriceUsd)} /> : na}
          <small>{latest ? <Roll value={`${etTime(latest.observedAt)} ET`} /> : <span className="say">Not recorded</span>}</small>
        </dd>
        <dt>Gap</dt>
        <dd>
          {latest?.gapPct == null ? na : <GapRollPill gap={latest.gapPct} tradable={view.tradable} />}
          <small className="say">{view.tradable ? `${view.label}, tradable now` : `${view.label}, not tradable`}</small>
        </dd>
        <dt>Multiplier</dt>
        <dd>{latest?.multiplier == null ? na : <Roll value={formatMultiplier(latest.multiplier)} />}</dd>
        <dt>Liquidity</dt>
        <dd>{latest?.liquidityUsd == null ? na : <Roll value={compactUsd(latest.liquidityUsd)} />}</dd>
        <dt>Mint</dt>
        <dd>
          <span title={token.mint}>{shortMint(token.mint)}</span>
          <button type="button" aria-label="Copy mint address" onClick={copy}>
            <Glyph name="copy" />
          </button>
          <small className="say">Verified</small>
        </dd>
      </dl>
    </section>
  );
}
