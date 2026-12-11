"use client";

import Link from "next/link";
import { type CSSProperties, type KeyboardEvent, type MouseEvent, useState } from "react";
import { compactUsd, dur, pct, isUp } from "@/components/app/fmt";
import { IssuerLogo, Logo } from "@/components/app/logo";
import { isOpenAt } from "@/components/app/market-card";
import { usePageShortcuts } from "@/components/app/page-keys";
import { Roll } from "@/components/app/roll";
import { useNow } from "@/components/app/stores";
import type { SessionState } from "@/lib/domain/types";
import { LADDER_SIZES_USD, type LadderRow, MIN_ACTIONABLE_NET_PCT, type Opportunity } from "@/lib/trade/types";
import { Dropdown, nb, Retry, Seg } from "./controls";
import { isActionable, ladderRowAt, segmentBox, sortedLadder, tradeHref, waterfallScale, waterfallSegments } from "./opportunity-model";

export interface DriftEntry {
  rwaId: string;
  name: string;
  ticker: string;
  image: string | null;
  liquidityUsd: number;
  gapPct: number;
  tradable: boolean;
}

type Side = "all" | Opportunity["side"];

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

function Waterfall({ row }: { row: LadderRow }) {
  const segments = waterfallSegments(row);
  const scale = waterfallScale(segments);
  return (
    <ul className="wf" aria-label={`Gross ${pct(row.grossPct)}, entry cost ${cost(row.entryCostPct)}, exit cost ${cost(row.exitCostPct)}, net ${pct(row.netPct)}`}>
      {segments.map((segment, k) => {
        const box = segmentBox(segment, scale);
        const cls = segment.key === "gross" ? "g" : segment.key === "entry" ? "c1" : segment.key === "exit" ? "c2" : "n";
        const negative = segment.key === "net" && segment.valuePct < 0;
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
            <em className="mono">{segment.kind === "cost" ? cost(segment.valuePct) : pct(segment.valuePct)}</em>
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
}: {
  opportunity: Opportunity;
  row: LadderRow;
  size: number;
  index: number;
  image: string | null;
  expanded: boolean;
  onToggle: () => void;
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
            <div className="ladder" aria-label="Net edge by size">
              {ladder.map((r) => (
                <span key={r.sizeUsd} className={r.netPct >= MIN_ACTIONABLE_NET_PCT ? "up" : r.netPct < 0 ? "down" : ""}>
                  {compactUsd(r.sizeUsd)} {pct(r.netPct)}
                </span>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

export function OpportunitiesView({
  status,
  rows,
  serverNow,
  equities,
  commodities,
  drift,
  images,
}: {
  status: "ok" | "error";
  rows: Opportunity[];
  serverNow: number;
  equities: SessionState | null;
  commodities: SessionState | null;
  drift: DriftEntry[];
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
  const list = rows
    .filter((o) => side === "all" || o.side === side)
    .map((o) => ({ o, row: ladderRowAt(sortedLadder(o.ladder), size) }))
    .filter((entry): entry is { o: Opportunity; row: LadderRow } => isActionable(entry.row, minNet))
    .sort((a, b) => b.row.netPct - a.row.netPct);

  const toggle = (mint: string) =>
    setExpanded((prev) => {
      const next = new Set(prev);
      if (!next.delete(mint)) next.add(mint);
      return next;
    });

  const nyse: [string, string, string] = !equities
    ? ["NYSE", "–", "Market status unavailable"]
    : open
      ? ["NYSE closes in", equities.nextCloseAt ? dur(equities.nextCloseAt - now) : "Open", "Gaps tradable now"]
      : ["NYSE opens in", dur(equities.nextOpenAt - now), `${ET.format(equities.nextOpenAt)} ET · ${equities.closedReason ?? "closed"}`];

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
          <span>Lower the minimum or try a smaller size.</span>
        </div>
      );
    } else if (open || !equities) {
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
    } else {
      empty = (
        <div className="oe" role="status">
          {CLOCK}
          <span className="oe-t">
            <b>NYSE is closed. Nothing is tradable.</b>
            <span>Gaps below are drift, not opportunities.</span>
          </span>
          <span className="oe-cd mono">
            <Roll value={nb(dur(equities.nextOpenAt - now))} />
            <small>to the open · {ET.format(equities.nextOpenAt)} ET</small>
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
          <b>
            <Roll value={String(rows.length)} />
          </b>
          <span>{status !== "ok" ? "Couldn't load" : open ? "Best net first" : "Market closed"}</span>
        </div>
        <div className="kpi">
          <small>{nyse[0]}</small>
          <b>{nyse[1] === "–" ? <span className="na">–</span> : <Roll value={nb(nyse[1])} />}</b>
          <span>{nyse[2]}</span>
        </div>
        <div className="kpi">
          <small>Gold session</small>
          <b className="say">{gold.value === "–" ? <span className="na">–</span> : gold.value}</b>
          <span>{gold.sub}</span>
        </div>
        <div className="kpi">
          <small>Listing threshold</small>
          <b>
            <Roll value={`${MIN_ACTIONABLE_NET_PCT.toFixed(2)}%`} />
          </b>
          <span>Net, after costs</span>
        </div>
      </section>

      <div className="bar">
        <Seg
          label="Direction"
          items={[
            { key: "all", label: "All", count: rows.length },
            {
              key: "buy_token",
              label: (
                <>
                  <span className="down" aria-hidden>
                    ▼
                  </span>
                  Buy below
                </>
              ),
              count: rows.filter((o) => o.side === "buy_token").length,
            },
            {
              key: "sell_token",
              label: (
                <>
                  <span className="up" aria-hidden>
                    ▲
                  </span>
                  Sell above
                </>
              ),
              count: rows.filter((o) => o.side === "sell_token").length,
            },
          ]}
          value={side}
          onChange={setSide}
        />
        <div className="tools">
          <Dropdown label="Min net" options={MIN_NETS.map((v) => [v, `≥ ${v.toFixed(2)}%`] as const)} value={minNet} onChange={setMinNet} />
          <Dropdown label="Size" options={LADDER_SIZES_USD.map((v) => [v as number, compactUsd(v)] as const)} value={size} onChange={setSize} />
        </div>
      </div>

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
                />
              ))
            : empty}
        </div>
      </div>

      {drift.length > 0 && (
        <section className="dft" aria-labelledby="driftH">
          <h2 id="driftH">
            {open ? "Widest gaps now" : "Widest drift"}
            <span>{open ? "Gross, before costs" : "Not tradable"}</span>
          </h2>
          <div className="dl">
            {drift.map((g, i) => {
              const up = isUp(g.gapPct);
              const tradable = open && g.tradable;
              return (
                <Link className="dc" key={g.rwaId} href={`/asset/${encodeURIComponent(g.rwaId)}`} style={{ "--i": i } as CSSProperties}>
                  <Logo ticker={g.ticker} image={g.image} size={28} />
                  <span className="nm">
                    <b>{g.name}</b>
                    <em>
                      {g.ticker} · {compactUsd(g.liquidityUsd)}
                    </em>
                  </span>
                  <span className={`gp ${up ? "up" : "down"}${tradable ? "" : " drift"}`}>
                    <span aria-hidden>{up ? "▲" : "▼"}</span> <Roll value={pct(g.gapPct)} />
                    <span className="sr">{tradable ? ", tradable" : ", drift, not tradable"}</span>
                  </span>
                </Link>
              );
            })}
          </div>
        </section>
      )}
    </>
  );
}
