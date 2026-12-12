"use client";

import Link from "next/link";
import { useMemo, useState, useSyncExternalStore } from "react";
import { etTime, isUp, pct, usd } from "@/components/app/fmt";
import { Roll } from "@/components/app/roll";
import { paperPnl, readPaperBook, type PaperTrade } from "@/components/trade/paper";
import { usePaperBook } from "@/components/trade/use-paper-book";
import { shortMint } from "@/lib/format";
import { positionPnl, totalPnl, type PnlTotals, type PositionPnl } from "@/lib/holdings/pnl";
import { JOURNAL_EVENT, JOURNAL_STORAGE_KEY, parseJournal, type JournalEntry } from "@/lib/journal/journal";
import { MAX_MARK_MINTS } from "@/lib/holdings/limits";
import type { HoldingsData, MarkView, PositionView } from "./holdings-api";

function storage(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

export function readJournalRaw(): string | null {
  try {
    return storage()?.getItem(JOURNAL_STORAGE_KEY) ?? null;
  } catch {
    return null;
  }
}

export function subscribeJournal(listener: () => void): () => void {
  const onStorage = (event: StorageEvent) => {
    if (event.key === JOURNAL_STORAGE_KEY) listener();
  };
  window.addEventListener(JOURNAL_EVENT, listener);
  window.addEventListener("storage", onStorage);
  return () => {
    window.removeEventListener(JOURNAL_EVENT, listener);
    window.removeEventListener("storage", onStorage);
  };
}

const noJournal = () => null;

export function markMintsFor(owner: string): string[] {
  const journal = parseJournal(readJournalRaw()).filter((entry) => entry.wallet === owner);
  const paper = readPaperBook(storage());
  return [...new Set([...journal.map((entry) => entry.mint), ...paper.map((trade) => trade.mint)])].slice(0, MAX_MARK_MINTS);
}

export interface Tracked {
  mint: string;
  ticker: string;
  tokenSymbol: string;
  rwaId: string;
  held: boolean;
  nowTradable: boolean;
  boughtInDrift: boolean;
  pnl: PositionPnl;
}

export interface WalletPnl {
  entries: JournalEntry[];
  byMint: Map<string, Tracked>;
  totals: PnlTotals;
  paper: PaperTrade[];
  marks: Map<string, { pricePerShareUsd: number | null; ticker: string }>;
}

function tracked(mint: string, entries: JournalEntry[], position: PositionView | undefined, mark: MarkView | undefined): Tracked | null {
  const info = position ?? mark;
  if (!info) return null;
  const fills = entries.map((entry) => ({
    side: entry.side,
    shares: entry.tokenAmount,
    usd: entry.usdcAmount,
    referencePrice: entry.referencePrice,
    gapPct: entry.gapPct,
    at: entry.at,
  }));
  const pnl = positionPnl(fills, {
    heldShares: position ? (position.pricePerShareUsd !== null ? position.shares : null) : 0,
    pricePerShareUsd: info.pricePerShareUsd,
    gapPct: info.gapPct,
  });
  return { mint, ticker: info.ticker, tokenSymbol: info.tokenSymbol, rwaId: info.rwaId, held: Boolean(position), nowTradable: info.verdict === "premium", boughtInDrift: entries.some((entry) => entry.side === "buy" && entry.entryDrift === true), pnl };
}

export function useWalletPnl(data: HoldingsData): WalletPnl {
  const raw = useSyncExternalStore(subscribeJournal, readJournalRaw, noJournal);
  const { trades: paper } = usePaperBook();
  return useMemo(() => {
    const positions = new Map(data.positions.map((p) => [p.mint, p]));
    const marks = new Map(data.marks.map((m) => [m.mint, m]));
    const entries = parseJournal(raw)
      .filter((entry) => entry.wallet === data.owner && (positions.has(entry.mint) || marks.has(entry.mint)))
      .sort((a, b) => b.at - a.at);
    const groups = new Map<string, JournalEntry[]>();
    for (const entry of entries) groups.set(entry.mint, [...(groups.get(entry.mint) ?? []), entry]);
    const byMint = new Map<string, Tracked>();
    for (const [mint, list] of groups) {
      const row = tracked(mint, list, positions.get(mint), marks.get(mint));
      if (row) byMint.set(mint, row);
    }
    const priceOf = new Map<string, { pricePerShareUsd: number | null; ticker: string }>();
    for (const m of data.marks) priceOf.set(m.mint, { pricePerShareUsd: m.pricePerShareUsd, ticker: m.ticker });
    for (const p of data.positions) priceOf.set(p.mint, { pricePerShareUsd: p.pricePerShareUsd, ticker: p.ticker });
    return { entries, byMint, totals: totalPnl([...byMint.values()].map((t) => t.pnl)), paper, marks: priceOf };
  }, [data, raw, paper]);
}

const money = (v: number) => `$${Math.abs(v).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const shares = (v: number) => (v < 1 ? v.toLocaleString("en-US", { maximumSignificantDigits: 3 }) : v.toLocaleString("en-US", { maximumFractionDigits: 4 }));

function Delta({ value, roll = false }: { value: number; roll?: boolean }) {
  const up = isUp(value);
  const text = `${up ? "▲ +" : "▼ −"}${money(value)}`;
  return <span className={up ? "up" : "down"}>{roll ? <Roll value={text} /> : text}</span>;
}

function Pct({ value }: { value: number | null }) {
  if (value === null) return null;
  return <span className={isUp(value) ? "up" : "down"}>{pct(value)}</span>;
}

export function PnlSummary({ pnl }: { pnl: WalletPnl }) {
  const { totals } = pnl;
  const open = totals.costBasisUsd > 0;
  return (
    <div>
      <small>P&amp;L · this device</small>
      <b>{open ? <Delta value={totals.unrealizedUsd} roll /> : <Roll value="–" />}</b>
      <span>
        {totals.tracked === 0 ? (
          "No trades through Parallax"
        ) : (
          <>
            {open ? (
              <>
                <Pct value={totals.unrealizedPct} /> on {money(totals.costBasisUsd)}
              </>
            ) : (
              "Nothing open"
            )}
            {totals.realizedCostUsd > 0 && (
              <>
                {" · realized "}
                <Delta value={totals.realizedUsd} />
              </>
            )}
          </>
        )}
      </span>
    </div>
  );
}

export function PnlCell({ row }: { row: Tracked | undefined }) {
  if (!row || row.pnl.openShares <= 0) return <span className="r pnl c-pnl na">No cost basis</span>;
  const { pnl } = row;
  return (
    <span className="r mono pnl c-pnl">
      {pnl.unrealizedUsd === null ? "–" : <Delta value={pnl.unrealizedUsd} />}
      <span className="sub">
        {pnl.unrealizedPct === null ? "No price now" : <Pct value={pnl.unrealizedPct} />}
        {pnl.untrackedShares > 0 && " · part"}
      </span>
    </span>
  );
}

function premiumLine(row: Tracked): string {
  const { premium, premiumMissing } = row.pnl;
  if (premium) return `Paid ${pct(premium.entryGapPct, 1)} vs real, now ${pct(premium.nowGapPct, 1)}${row.nowTradable ? "" : " (drift)"}`;
  if (premiumMissing === "entry_reference") return row.boughtInDrift ? "Bought while the market was closed, so no live premium to measure" : "Real price at entry was not recorded";
  if (premiumMissing === "now_reference") return "No real price right now";
  return "";
}

function Breakdown({ row }: { row: Tracked }) {
  const { pnl } = row;
  const split = pnl.premium;
  return (
    <li>
      <div className="bd-h">
        <Link href={`/asset/${encodeURIComponent(row.rwaId)}`}>
          <b>{row.ticker}</b> <em className="mono">{row.tokenSymbol}</em>
        </Link>
        <span className="mono">
          {pnl.openShares > 0 ? (
            <>
              {shares(pnl.openShares)} sh · avg {usd(pnl.avgCostPerShare)}
            </>
          ) : (
            "Closed"
          )}
        </span>
      </div>
      {pnl.openShares > 0 && <p className="prem">{premiumLine(row)}</p>}
      <dl className="mono">
        {pnl.openShares > 0 && (
          <>
            <dt>Unrealized</dt>
            <dd>
              {pnl.unrealizedUsd === null ? "–" : <Delta value={pnl.unrealizedUsd} />} <Pct value={pnl.unrealizedPct} />
            </dd>
          </>
        )}
        {split && (
          <>
            <dt>Stock move</dt>
            <dd>
              <Delta value={split.stockMoveUsd} />
            </dd>
            <dt>Premium change</dt>
            <dd>
              <Delta value={split.premiumChangeUsd} />
            </dd>
            <dt>Fees &amp; slippage</dt>
            <dd>
              <Delta value={-split.executionUsd} />
            </dd>
          </>
        )}
        {pnl.realizedCostUsd > 0 && (
          <>
            <dt>Realized</dt>
            <dd>
              <Delta value={pnl.realizedUsd} /> <Pct value={pnl.realizedPct} />
            </dd>
          </>
        )}
      </dl>
      {(pnl.untrackedShares > 0 || pnl.missingShares > 0 || pnl.unmatchedSellShares > 0) && (
        <p className="note2">
          {[
            pnl.untrackedShares > 0 && `${shares(pnl.untrackedShares)} sh held without cost basis`,
            pnl.missingShares > 0 && `${shares(pnl.missingShares)} sh no longer in this wallet`,
            pnl.unmatchedSellShares > 0 && `${shares(pnl.unmatchedSellShares)} sh sold without a recorded buy`,
          ]
            .filter(Boolean)
            .join(" · ")}
        </p>
      )}
    </li>
  );
}

const TRADES_SHOWN = 8;

export function YourTrades({ pnl }: { pnl: WalletPnl }) {
  const [all, setAll] = useState(false);
  const rows = [...pnl.byMint.values()].sort((a, b) => Number(b.held) - Number(a.held) || (b.pnl.valueUsd ?? 0) - (a.pnl.valueUsd ?? 0));
  if (pnl.entries.length === 0 && pnl.paper.length === 0) return null;
  const list = all ? pnl.entries : pnl.entries.slice(0, TRADES_SHOWN);
  return (
    <section className="yt" aria-label="Your trades">
      {pnl.entries.length > 0 && (
        <>
          <h3>Trades made through Parallax on this device</h3>
          <ul className="bd">
            {rows.map((row) => (
              <Breakdown key={row.mint} row={row} />
            ))}
          </ul>
          <ul className="tl" aria-label="Live trades, most recent first">
            {list.map((entry) => {
              const name = pnl.byMint.get(entry.mint)?.ticker ?? shortMint(entry.mint);
              return (
                <li key={entry.signature}>
                  <span className={`sd ${entry.side}`}>{entry.side === "buy" ? "Buy" : "Sell"}</span>
                  <span>
                    <b>{name}</b> <span className="mono">{shares(entry.tokenAmount)} sh</span>
                  </span>
                  <span className="mono r">{money(entry.usdcAmount)}</span>
                  <span className="mono r c-gap">{entry.gapPct === null ? "gap –" : `gap ${pct(entry.gapPct, 1)}`}</span>
                  <span className="mono r c-at">{etTime(entry.at, { month: "short", day: "numeric" })} ET</span>
                  <a className="r" href={`https://solscan.io/tx/${encodeURIComponent(entry.signature)}`} target="_blank" rel="noopener noreferrer" aria-label={`View ${entry.side} of ${name} on Solscan`}>
                    Solscan
                  </a>
                </li>
              );
            })}
          </ul>
          {pnl.entries.length > TRADES_SHOWN && (
            <button className="more" type="button" aria-expanded={all} onClick={() => setAll((v) => !v)}>
              {all ? "Show fewer" : `Show all ${pnl.entries.length} trades`}
            </button>
          )}
        </>
      )}
      {pnl.paper.length > 0 && <PaperTrades pnl={pnl} />}
    </section>
  );
}

function PaperTrades({ pnl }: { pnl: WalletPnl }) {
  const rows = pnl.paper.map((trade) => {
    const mark = pnl.marks.get(trade.mint);
    return { trade, ticker: mark?.ticker ?? trade.symbol, result: paperPnl(trade, mark?.pricePerShareUsd ?? null) };
  });
  const priced = rows.filter((row) => row.result !== null);
  const total = priced.reduce((t, row) => t + row.result!.pnlUsd, 0);
  return (
    <>
      <h3 className="ph3">
        Paper <span>simulated, this device, any wallet</span>
        {priced.length > 0 && (
          <span className="mono tot">
            <Delta value={total} />
          </span>
        )}
      </h3>
      <ul className="tl">
        {rows.map(({ trade, ticker, result }) => (
          <li key={trade.id}>
            <span className={`sd ${trade.side}`}>{trade.side === "buy" ? "Buy" : "Sell"}</span>
            <span>
              <b>{ticker}</b> <span className="mono">at {usd(trade.entryPricePerShareUsd)}</span>
            </span>
            <span className="mono r">{money(trade.sizeUsd)}</span>
            <span className="mono r c-gap">{result === null ? "–" : <Pct value={result.pnlPct} />}</span>
            <span className="mono r c-at">{etTime(trade.at, { month: "short", day: "numeric" })} ET</span>
            <span className="mono r">{result === null ? "No price" : <Delta value={result.pnlUsd} />}</span>
          </li>
        ))}
      </ul>
    </>
  );
}
