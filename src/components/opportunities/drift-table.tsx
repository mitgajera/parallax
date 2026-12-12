"use client";

import Link from "next/link";
import { type CSSProperties, useMemo } from "react";
import { compactUsd, GapPill, usd } from "@/components/app/fmt";
import { IssuerLogo, Logo } from "@/components/app/logo";
import { type PackedSeries, unpackHourly } from "@/components/board/gap-chart-geometry";
import { RowSpark } from "@/components/board/gap-sparkline";
import { Retry } from "./controls";
import { alertHref, type DriftEntry, type Side } from "./drift-model";

const BELL = (
  <svg viewBox="0 0 16 16" aria-hidden>
    <path d="M4 11V7.5a4 4 0 0 1 8 0V11l1 1.5H3zM6.5 14h3" />
  </svg>
);

const OPEN = (
  <svg viewBox="0 0 16 16" aria-hidden>
    <path d="M5 11 11 5M6 5h5v5" />
  </svg>
);

const EMPTY_COPY: Record<Side, string> = {
  all: "No liquid company has a real price to compare yet.",
  buy_token: "No liquid token is trading below its real price.",
  sell_token: "No liquid token is trading above its real price.",
};

export function DriftTable({
  entries,
  status,
  series,
  side,
  open,
  now,
}: {
  entries: DriftEntry[];
  status: "ok" | "error";
  series: Record<string, PackedSeries> | null;
  side: Side;
  open: boolean;
  now: number;
}) {
  const points = useMemo(() => new Map(Object.entries(series ?? {}).map(([mint, packed]) => [mint, unpackHourly(packed)])), [series]);
  const alertLabel = open ? "Alert" : "Alert at open";

  return (
    <div className={`table dtab${entries.length ? "" : " none"}`} role="region" aria-labelledby="driftH">
      <div className="th dt" aria-hidden>
        <span>Company</span>
        <span className="r c-real">{open ? "Real" : "Last close"}</span>
        <span className="r c-tok">Token</span>
        <span className="r">{open ? "Gap" : "Drift"}</span>
        <span className="c-spark">Gap · 72h</span>
        <span className="r c-iss">Issuers</span>
        <span className="r c-liq">Liquidity</span>
        <span />
      </div>
      <div aria-live="polite">
        {status === "error" ? (
          <div className="err" role="alert">
            <b>Couldn&apos;t load market prices</b>
            <span>Usually brief.</span>
            <Retry />
          </div>
        ) : entries.length === 0 ? (
          <div className="empty">
            <b>{EMPTY_COPY[side]}</b>
            <span>Liquid means $25K or more across issuers.</span>
          </div>
        ) : (
          entries.map((entry, index) => {
            const assetHref = `/asset/${encodeURIComponent(entry.rwaId)}`;
            const extra = entry.issuers.length - 3;
            return (
              <div className="dt drow" key={entry.rwaId} style={{ "--i": Math.min(index, 14) } as CSSProperties}>
                <Link className="co" href={assetHref}>
                  <Logo ticker={entry.ticker} image={entry.image} size={30} />
                  <span className="nm">
                    <b>{entry.name}</b>
                    <em>{entry.ticker}</em>
                  </span>
                </Link>
                <span className="r mono c-real">{entry.real === null ? <span className="na">–</span> : usd(entry.real)}</span>
                <span className="r mono tokc c-tok">{entry.tok === null ? <span className="na">–</span> : usd(entry.tok)}</span>
                <span className="r">
                  <GapPill gap={entry.gap} tradable={open && entry.tradable} />
                </span>
                <span className="sp c-spark">{series === null ? <span className="na">–</span> : <RowSpark points={points.get(entry.sparkMint)} now={now} />}</span>
                <span className="r iss c-iss">
                  {entry.issuers.slice(0, 3).map((name) => (
                    <IssuerLogo key={name} name={name} size={18} />
                  ))}
                  {extra > 0 && <em>+{extra}</em>}
                </span>
                <span className="r mono dim c-liq">{compactUsd(entry.liquidityUsd)}</span>
                <span className="acts">
                  <Link className="trade al" href={alertHref(entry)} aria-label={`${alertLabel} for ${entry.ticker}`}>
                    {BELL}
                    <span>{alertLabel}</span>
                  </Link>
                  <Link className="chev" href={assetHref} aria-label={`Open ${entry.name}`}>
                    {OPEN}
                  </Link>
                </span>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
