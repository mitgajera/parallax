"use client";

import Link from "next/link";
import { type CSSProperties, type KeyboardEvent, type MouseEvent, useState } from "react";
import { compactUsd, dur, pct, isUp, usd } from "@/components/app/fmt";
import { IssuerLogo, Logo } from "@/components/app/logo";
import { isOpenAt } from "@/components/app/market-card";
import { usePageShortcuts } from "@/components/app/page-keys";
import { Roll } from "@/components/app/roll";
import { useNow } from "@/components/app/stores";
import type { PackedSeries } from "@/components/board/gap-chart-geometry";
import type { SessionState } from "@/lib/domain/types";
import { LADDER_SIZES_USD, type LadderRow, MIN_ACTIONABLE_NET_PCT, type Opportunity } from "@/lib/trade/types";
import { Dropdown, nb, Retry, Seg } from "./controls";
import { bySide, DRIFT_LIMIT, type DriftEntry, gapSide, type Side, sideCounts } from "./drift-model";
import { DriftTable } from "./drift-table";
import { isActionable, ladderRowAt, segmentBox, sortedLadder, tradeHref, waterfallScale, waterfallSegments } from "./opportunity-model";

const ET = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", weekday: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
const MIN_NETS = [0.1, 0.25, 0.5, 1].filter((v) => v >= MIN_ACTIONABLE_NET_PCT);
const cost = (v: number) => `−${Math.abs(v).toFixed(2)}%`;

const CLOCK = (
  <span className="oe-ic" aria-hidden>
    <svg viewBox="0 0 16 16">
      <circle cx="8" cy="8" r="5.5" />
      <path d="M8 5v3l2 1.5" />
    </svg>
  </span>
);

function AlertLink() {
  return (
    <Link className="lnk2" href="/alerts">
      Alert me
      <svg viewBox="0 0 16 16" aria-hidden>
        <path d="M3 8h10M9 4l4 4-4 4" />
      </svg>
    </Link>
  );
}

function ago(ms: number): string {
  const seconds = Math.max(0, Math.round(ms / 1000));
  return seconds < 60 ? `${seconds}s ago` : `${Math.round(seconds / 60)}m ago`;
}

function Waterfall({ row }: { row: LadderRow }) {
  const segments = waterfallSegments(row);
  const scale = waterfallScale(segments);
  return (
    <ul className="wf" aria-label={`Gross ${pct(row.grossPct)}, entry cost ${cost(row.entryCostPct)}, exit cost ${cost(row.exitCostPct)}, net ${pct(row.netPct)}`}>
      {segments.map((segment, k) => {
        const box = segmentBox(segment, scale);
        const cls = segment.key === "gross" ? "g" : segment.key === "entry" ? "c1" : segment.key === "exit" ? "c2" : "n";
        const negative = segment.key === "net" && segment.valuePct < 0;
        const tone = segment.kind === "cost" ? "dn" : segment.kind === "net" ? (negative ? "dn" : "upv") : "";
        return (
          <li key={segment.key} className={segment.key === "net" ? "n" : undefined}>
            <span>{segment.label}</span>
            <span className="trk">
              <span
                className={`wb ${cls}`}
                style={
                  {
                    "--k": k,
                    left: `${box.leftPct}%`,
                    width: `${Math.max(0.6, box.widthPct)}%`,
                    ...(negative ? { background: "var(--down-bg)", boxShadow: "inset 0 0 0 1px var(--down)" } : {}),
                  } as CSSProperties
                }
              />
            </span>
            <em className={`mono ${tone}`}>{segment.kind === "cost" ? cost(segment.valuePct) : pct(segment.valuePct)}</em>
          </li>
        );
      })}
    </ul>
  );
}

function OpportunityRow({
  opportunity: o,
  row,
  size,
  index,
  image,
  expanded,
  onToggle,
  now,
}: {
  opportunity: Opportunity;
  row: LadderRow;
  size: number;
  index: number;
  image: string | null;
  expanded: boolean;
  onToggle: () => void;
  now: number;
}) {
  const ladder = sortedLadder(o.ladder);
  const detailId = `det-${o.mint}`;
  const onKey = (event: KeyboardEvent<HTMLDivElement>) => {
    if ((event.key === "Enter" || event.key === " ") && event.target === event.currentTarget) {
      event.preventDefault();
      onToggle();
    }
  };
  const onClick = (event: MouseEvent<HTMLDivElement>) => {
    if (!(event.target as Element).closest("a, button")) onToggle();
  };
  return (
    <div className={`grp${expanded ? " ex" : ""}`} style={{ "--i": Math.min(index, 14) } as CSSProperties}>
      <div
        className="ot orow"
        tabIndex={0}
        aria-expanded={expanded}
        aria-controls={detailId}
        aria-label={`${o.ticker}: net ${pct(row.netPct)} at ${compactUsd(size)}. Toggle cost breakdown`}
        onClick={onClick}
        onKeyDown={onKey}
      >
        <span className="co">
          <Logo ticker={o.ticker} image={image} size={30} />
          <span className="nm">
            <b>{o.ticker}</b>
            <em>{o.assetName}</em>
          </span>
        </span>
        <span className="c-dir">
          {o.side === "buy_token" ? <span className="dir down">▼ Buy below real</span> : <span className="dir up">▲ Sell above real</span>}
        </span>
        <span className="r mono c-gross">
          <Roll value={pct(row.grossPct)} />
        </span>
        <span className="r mono costc c-cost">
          <Roll value={cost(row.entryCostPct + row.exitCostPct)} />
        </span>
        <span className={`r mono net ${row.netPct >= 0 ? "up" : "down"}`}>
          {row.netPct >= 0 ? "▲" : "▼"} <Roll value={pct(row.netPct)} />
        </span>
        <span className="r mono c-max">{o.maxSizeUsd === null ? <span className="na">–</span> : compactUsd(o.maxSizeUsd)}</span>
        <span className="issc c-iss">
          <IssuerLogo name={o.issuerName} size={18} />
          <span>
            {o.issuerName} · {o.tokenSymbol}
          </span>
        </span>
        <Link className="trade" href={tradeHref(o, size)} aria-label={`Trade ${o.tokenSymbol}`}>
          Trade
          <svg viewBox="0 0 16 16" aria-hidden>
            <path d="M5 11 11 5M6 5h5v5" />
          </svg>
        </Link>
        <button type="button" className="chev c-chev" aria-label={`Show cost breakdown for ${o.tokenSymbol}`} aria-expanded={expanded} aria-controls={detailId} onClick={onToggle}>
          <svg viewBox="0 0 16 16" aria-hidden>
            <path d="m4.5 6.5 3.5 3.5 3.5-3.5" />
          </svg>
        </button>
      </div>
      <div className="det" id={detailId} inert={!expanded}>
        <div className="det-in">
          <div className="det-g">
            <div>{expanded && <Waterfall row={row} />}</div>
            <div className="det-side">
              <div className="det-h">Net edge by trade size</div>
              <div className="ladder" aria-label="Net edge by size">
                {ladder.map((r) => (
                  <span key={r.sizeUsd} className={`${r.netPct >= MIN_ACTIONABLE_NET_PCT ? "up" : r.netPct < 0 ? "down" : ""}${r.sizeUsd === size ? " on" : ""}`}>
                    <small>{compactUsd(r.sizeUsd)}</small>
                    <b>{pct(r.netPct)}</b>
                  </span>
                ))}
              </div>
              <dl className="det-px">
                <div>
                  <dt>Real share</dt>
                  <dd className="mono">{usd(o.referencePrice)}</dd>
                </div>
                <div>
                  <dt>Token mid</dt>
                  <dd className="mono">{usd(o.tokenMidUsd)}</dd>
                </div>
                <div>
                  <dt>Quoted</dt>
                  <dd className="mono">{ago(now - o.computedAt)}</dd>
                </div>
              </dl>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

function MarketStrip({ equities, now }: { equities: SessionState | null; now: number }) {
  if (!equities) {
    return (
      <div className="mst" role="status">
        <span className="mst-d" aria-hidden />
        <span className="mst-t">
          <b>NYSE status unavailable</b>
          <span>Gaps below are not tradable until it is known.</span>
        </span>
      </div>
    );
  }
  return (
    <div className="mst" role="status">
      <span className="mst-d" aria-hidden />
      <span className="mst-t">
        <b>NYSE closed</b>
        <span>Drift only, nothing is tradable</span>
      </span>
      <span className="mst-cd">
        <b className="mono">
          <Roll value={nb(dur(equities.nextOpenAt - now))} />
        </b>
        <span>
          to open · {ET.format(equities.nextOpenAt)} ET{equities.closedReason ? ` · ${equities.closedReason}` : ""}
        </span>
      </span>
    </div>
  );
}

const sideLabel = (side: Side, text: string) =>
  side === "all" ? (
    text
  ) : (
    <>
      <span className={side === "buy_token" ? "down" : "up"} aria-hidden>
        {side === "buy_token" ? "▼" : "▲"}
      </span>
      {text}
    </>
  );

export function OpportunitiesView({
  status,
  rows,
  serverNow,
  equities,
  commodities,
  drift,
  series,
  images,
}: {
  status: "ok" | "error";
  rows: Opportunity[];
  serverNow: number;
  equities: SessionState | null;
  commodities: SessionState | null;
  drift: DriftEntry[] | null;
  series: Record<string, PackedSeries> | null;
  images: Record<string, string | null>;
}) {
  const now = useNow(serverNow);
  const [side, setSide] = useState<Side>("all");
  const [minNet, setMinNet] = useState(MIN_ACTIONABLE_NET_PCT);
  const [size, setSize] = useState<number>(1_000);
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(new Set());
  usePageShortcuts([
    ["Tab", "Move between rows"],
    ["Enter", "Show cost breakdown"],
  ]);

  const open = equities ? isOpenAt(equities, now) : false;
  const showOpps = open || rows.length > 0 || status === "error";
  const gaps = drift ?? [];
  const driftShown = bySide(gaps, side, (e) => gapSide(e.gap)).slice(0, DRIFT_LIMIT);
  const counts = showOpps ? sideCounts(rows, (o) => o.side) : sideCounts(gaps, (e) => gapSide(e.gap));
  const widest = gaps[0] ?? null;
  const overOne = gaps.filter((e) => Math.abs(e.gap) >= 1).length;

  const list = bySide(rows, side, (o) => o.side)
    .map((o) => ({ o, row: ladderRowAt(sortedLadder(o.ladder), size) }))
    .filter((entry): entry is { o: Opportunity; row: LadderRow } => isActionable(entry.row, minNet))
    .sort((a, b) => b.row.netPct - a.row.netPct);

  const toggle = (mint: string) =>
    setExpanded((prev) => {
      const next = new Set(prev);
      if (!next.delete(mint)) next.add(mint);
      return next;
    });

  const gold = !commodities
    ? { value: "–", sub: "Status unavailable" }
    : commodities.session === "open"
      ? { value: "Open", sub: commodities.nextCloseAt ? `closes ${ET.format(commodities.nextCloseAt)} ET` : "trading now" }
      : { value: "Closed", sub: `opens ${ET.format(commodities.nextOpenAt)} ET` };

  let empty = null;
  if (!list.length) {
    if (status === "error") {
      empty = (
        <div className="err" role="alert">
          <b>Couldn&apos;t load opportunities</b>
          <span>Usually brief.</span>
          <Retry />
        </div>
      );
    } else if (rows.length) {
      empty = (
        <div className="empty">
          <b>
            No opportunity clears {minNet.toFixed(2)}% net at {compactUsd(size)}.
          </b>
          <span>Lower the minimum, try a smaller size or another direction.</span>
        </div>
      );
    } else {
      empty = (
        <div className="oe">
          {CLOCK}
          <span className="oe-t">
            <b>No gap clears {MIN_ACTIONABLE_NET_PCT.toFixed(2)}% net right now.</b>
            <span>Rechecked every few minutes.</span>
          </span>
          <AlertLink />
        </div>
      );
    }
  }

  return (
    <>
      <section className="kpis" aria-label="Summary">
        <div className="kpi">
          <small>Live opportunities</small>
          <b>{status === "ok" ? <Roll value={String(rows.length)} /> : <span className="na">–</span>}</b>
          <span>{status !== "ok" ? "Couldn't load" : open ? "Netted after costs" : "NYSE closed"}</span>
        </div>
        {open && equities ? (
          <div className="kpi">
            <small>NYSE closes in</small>
            <b>{equities.nextCloseAt ? <Roll value={nb(dur(equities.nextCloseAt - now))} /> : <span className="na">–</span>}</b>
            <span>Gaps tradable now</span>
          </div>
        ) : (
          <div className={`kpi${widest ? (isUp(widest.gap) ? " up" : " down") : ""}`}>
            <small>{widest ? `Widest drift · ${widest.ticker}` : "Widest drift"}</small>
            <b>
              {widest ? (
                <>
                  <span className="kar" aria-hidden>
                    {isUp(widest.gap) ? "▲" : "▼"}
                  </span>
                  <Roll value={pct(widest.gap)} />
                </>
              ) : (
                <span className="na">–</span>
              )}
            </b>
            <span>{widest ? `${widest.name} · not tradable` : drift === null ? "Prices unavailable" : "No liquid company priced"}</span>
          </div>
        )}
        <div className="kpi">
          <small>{open ? "Gaps ±1% or wider" : "Drifting ±1% or more"}</small>
          <b>{drift === null ? <span className="na">–</span> : <Roll value={String(overOne)} />}</b>
          <span>{drift === null ? "Prices unavailable" : `of ${gaps.length} liquid companies`}</span>
        </div>
        <div className="kpi">
          <small>Gold session</small>
          <b className="say">{gold.value === "–" ? <span className="na">–</span> : gold.value}</b>
          <span>{gold.sub}</span>
        </div>
      </section>

      <div className="bar">
        <Seg
          label="Direction"
          items={[
            { key: "all" as const, label: sideLabel("all", "All"), count: counts.all },
            { key: "buy_token" as const, label: sideLabel("buy_token", "Buy below"), count: counts.buy_token },
            { key: "sell_token" as const, label: sideLabel("sell_token", "Sell above"), count: counts.sell_token },
          ]}
          value={side}
          onChange={setSide}
        />
        {showOpps && (
          <div className="tools">
            <Dropdown label="Min net" options={MIN_NETS.map((v) => [v, `≥ ${v.toFixed(2)}%`] as const)} value={minNet} onChange={setMinNet} />
            <Dropdown label="Size" options={LADDER_SIZES_USD.map((v) => [v as number, compactUsd(v)] as const)} value={size} onChange={setSize} />
          </div>
        )}
      </div>

      {showOpps && (
        <div className={`table${list.length ? "" : " none"}`} role="region" aria-label="Opportunities">
          <div className="th ot" aria-hidden>
            <span>Asset</span>
            <span className="c-dir">Direction</span>
            <span className="r c-gross">Gross gap</span>
            <span className="r c-cost">Est. costs</span>
            <span className="r">Net edge</span>
            <span className="r c-max">Max size</span>
            <span className="c-iss">Issuer</span>
            <span />
            <span className="c-chev" />
          </div>
          <div aria-live="polite">
            {list.length
              ? list.map(({ o, row }, index) => (
                  <OpportunityRow
                    key={o.mint}
                    opportunity={o}
                    row={row}
                    size={size}
                    index={index}
                    image={images[o.mint] ?? null}
                    expanded={expanded.has(o.mint)}
                    onToggle={() => toggle(o.mint)}
                    now={now}
                  />
                ))
              : empty}
          </div>
        </div>
      )}

      <section className="dft" aria-labelledby="driftH">
        {!open && <MarketStrip equities={equities} now={now} />}
        <h2 className="sh" id="driftH">
          {open ? "Widest gaps now" : "Widest drift right now"}
          <span>{open ? "Gross, before costs" : "Not tradable · liquid only"}</span>
        </h2>
        <DriftTable entries={driftShown} status={drift === null ? "error" : "ok"} series={series} side={side} open={open} now={serverNow} />
      </section>
    </>
  );
}
