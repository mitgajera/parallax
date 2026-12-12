"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { usd } from "@/components/app/fmt";
import { Logo } from "@/components/app/logo";
import { type HoldingsData, requestHoldings } from "@/components/holdings/holdings-api";
import { Card, Empty, SkelLines } from "./card";
import { when } from "./use-local";

type State = { owner: string; result: { ok: true; data: HoldingsData } | { ok: false; message: string } };

const TOP = 5;

export function PortfolioCard({ address }: { address: string | null }) {
  const [state, setState] = useState<State | null>(null);
  const [attempt, setAttempt] = useState(0);
  const retry = useCallback(() => {
    setState(null);
    setAttempt((n) => n + 1);
  }, []);

  useEffect(() => {
    if (!address) return;
    const controller = new AbortController();
    void requestHoldings(address, [], controller.signal).then((result) => {
      if (!controller.signal.aborted) setState({ owner: address, result });
    });
    return () => controller.abort();
  }, [address, attempt]);

  if (!address) {
    return (
      <Card title="Portfolio" link={["Look up a wallet", "/holdings"]}>
        <Empty>Connect a wallet to see its tokenized stocks here. You can still look up any address on Holdings.</Empty>
      </Card>
    );
  }

  const current = state?.owner === address ? state.result : null;

  return (
    <Card title="Portfolio" link={["Open holdings", "/holdings"]}>
      {!current ? (
        <SkelLines n={4} />
      ) : !current.ok ? (
        <div className="pf-err" role="alert">
          <span>{current.message}</span>
          <button type="button" className="btn" onClick={retry}>
            Retry
          </button>
        </div>
      ) : (
        <Snapshot data={current.data} />
      )}
    </Card>
  );
}

function Snapshot({ data }: { data: HoldingsData }) {
  const { summary, positions, impostors } = data;
  if (positions.length === 0) {
    return (
      <Empty>
        No verified tokenized stocks in this wallet{impostors.length ? `, and ${impostors.length} lookalike token${impostors.length > 1 ? "s" : ""} flagged on Holdings` : ""}.
      </Empty>
    );
  }
  const top = [...positions].sort((a, b) => (b.valueUsd ?? -1) - (a.valueUsd ?? -1)).slice(0, TOP);
  const total = summary.valueUsd;
  return (
    <>
      <div className="pf-total">
        <div>
          <small>Token value</small>
          <b className="mono">{usd(total)}</b>
        </div>
        {summary.comparedValueUsd > 0 && (
          <div>
            <small>At the real price</small>
            <b className="mono dimb">{usd(summary.realValueUsd)}</b>
          </div>
        )}
        <span className="pf-note">
          {positions.length} position{positions.length > 1 ? "s" : ""}
          {summary.unpricedCount ? ` · ${summary.unpricedCount} unpriced` : ""} · as of {when(data.observedAt)}
        </span>
      </div>
      {impostors.length > 0 && (
        <p className="pf-warn" role="alert">
          {impostors.length} lookalike token{impostors.length > 1 ? "s" : ""} in this wallet. <Link href="/holdings">See which</Link>
        </p>
      )}
      <ul className="pf-rows">
        {top.map((p) => (
          <li key={p.mint}>
            <Link href={`/asset/${encodeURIComponent(p.rwaId)}`}>
              <Logo ticker={p.ticker} image={`/api/logo/${encodeURIComponent(p.mint)}`} size={28} />
              <span className="pf-nm">
                <b>{p.ticker}</b>
                <em>
                  {p.tokenSymbol} · {p.issuerName}
                </em>
              </span>
              <span className="pf-v mono">
                {p.valueUsd == null ? <span className="dim">No price</span> : usd(p.valueUsd)}
                {p.valueUsd != null && total > 0 && <em>{((p.valueUsd / total) * 100).toFixed(1)}%</em>}
              </span>
            </Link>
          </li>
        ))}
      </ul>
      {positions.length > TOP && <p className="pf-note">and {positions.length - TOP} more on Holdings</p>}
    </>
  );
}
