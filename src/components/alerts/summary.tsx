"use client";

import { useState } from "react";
import { etTime } from "@/components/app/fmt";
import { Logo } from "@/components/app/logo";
import { Roll } from "@/components/app/roll";
import { type AlertCompany, Gap, logoSrc } from "./parts";
import { type FollowDirection, listTickers, type PreviewState, previewRows } from "./preview";

export interface MarketInfo {
  open: boolean;
  nextOpenAt: number;
}

export type RuleStatus = "draft" | "waiting" | "active" | "changed";

const BADGE: Record<RuleStatus, string> = {
  draft: "Draft",
  waiting: "Waiting for Start",
  active: "Active in Telegram",
  changed: "Unsaved changes",
};

const STATE_LABEL: Record<PreviewState, string> = {
  fires: "Would ping",
  under: "Under trigger",
  drift: "Drift",
  none: "No live price",
};

const ROWS = 8;

const openTime = (ms: number) =>
  new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", weekday: "short", hour: "numeric", minute: "2-digit" }).format(ms);

function Direction({ direction }: { direction: FollowDirection }) {
  if (direction === "discount") return <b className="down">▼ below</b>;
  if (direction === "premium") return <b className="up">▲ above</b>;
  return <b>above or below</b>;
}

export function RuleSummary({
  status,
  companies,
  wallet,
  heldCount,
  bps,
  direction,
  digest,
  weekend,
  quiet,
  market,
  boardOk,
  asOf,
  refreshing,
  onRefresh,
}: {
  status: RuleStatus;
  companies: AlertCompany[];
  wallet: string | null;
  heldCount: number | null;
  bps: number;
  direction: FollowDirection;
  digest: boolean;
  weekend: boolean;
  quiet: string | null;
  market: MarketInfo | null;
  boardOk: boolean;
  asOf: number;
  refreshing: boolean;
  onRefresh(): void;
}) {
  const [all, setAll] = useState(false);
  const validBps = Number.isFinite(bps) && bps > 0;
  const rows = previewRows(companies, bps, direction);
  const firing = rows.filter((row) => row.state === "fires").length;
  const shown = all ? rows : rows.slice(0, ROWS);
  const empty = companies.length === 0 && !wallet;
  const subject = companies.length === 0 ? "anything in your wallet" : `${listTickers(companies.map((c) => c.ticker))}${wallet ? " or anything in your wallet" : ""}`;

  return (
    <section className="card sum" aria-labelledby="alert-sum-h">
      <div className="sum-h">
        <h2 id="alert-sum-h">Your alert</h2>
        <span className={`badge ${status}`}>
          <span className="dot" aria-hidden />
          {BADGE[status]}
        </span>
      </div>

      {empty ? (
        <p className="sum-empty">Pick a company or add a wallet to build your rule.</p>
      ) : (
        <>
          <p className="sentence" aria-live="polite">
            Ping me when <b>{subject}</b> trades at least{" "}
            <b className="mono">{validBps ? <Roll value={`${(bps / 100).toFixed(2)}%`} /> : "a valid gap"}</b> <Direction direction={direction} /> its real price, while
            the US market is open.
          </p>
          <ul className="facts">
            <li>Once per company, re-arms when the gap closes</li>
            {wallet && <li>Wallet {wallet}{heldCount !== null ? `, ${heldCount} held` : ", holdings read after you connect"}</li>}
            {digest && <li>Open digest 15 min before NYSE opens</li>}
            {weekend && <li>Weekend Signal lock and score</li>}
            {quiet && <li>Quiet {quiet}</li>}
          </ul>
        </>
      )}

      {companies.length > 0 && (
        <div className="now-box">
          <div className="now-h">
            <h3>Right now</h3>
            <span className="asof mono">{etTime(asOf)} ET</span>
            <button type="button" className="icon-btn" aria-label="Refresh live gaps" disabled={refreshing} aria-busy={refreshing} onClick={onRefresh}>
              <svg viewBox="0 0 16 16" aria-hidden className={refreshing ? "spin" : undefined}>
                <path d="M13.5 8a5.5 5.5 0 1 1-1.6-3.9" />
                <path d="M13.5 2.5v3h-3" />
              </svg>
            </button>
          </div>
          {!boardOk ? (
            <p className="note">Live gaps could not load. Refresh to try again.</p>
          ) : market && !market.open ? (
            <p className="note">
              Market closed. These gaps are drift, so nothing fires until the open, <span className="mono">{openTime(market.nextOpenAt)}</span> ET.
            </p>
          ) : (
            <p className="note">
              {firing > 0 ? (
                <>
                  <b className="mono">{firing}</b> of <span className="mono">{companies.length}</span> would ping now.
                </>
              ) : (
                "None past your trigger right now."
              )}
            </p>
          )}
          {boardOk && (
            <ul className="prev">
              {shown.map(({ company, token, state }) => (
                <li key={company.rwaId} className={state}>
                  <Logo ticker={company.ticker} image={logoSrc(company)} size={20} />
                  <span className="pt">
                    <b className="mono">{company.ticker}</b>
                    {token && <em className="mono">{token.symbol}</em>}
                  </span>
                  {token && token.gapPct !== null ? <Gap gap={token.gapPct} tradable={token.tradable} /> : <span className="gp-na">–</span>}
                  <span className="st">{STATE_LABEL[state]}</span>
                </li>
              ))}
            </ul>
          )}
          {boardOk && rows.length > ROWS && (
            <button type="button" className="chg showall" onClick={() => setAll((v) => !v)} aria-expanded={all}>
              {all ? "Show less" : `Show all ${rows.length}`}
            </button>
          )}
        </div>
      )}
    </section>
  );
}
