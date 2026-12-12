import type { Metadata } from "next";
import { connection } from "next/server";
import { Suspense } from "react";
import { PageKeysFoot, TopBar } from "@/components/app/top-bar";
import { AlertsView } from "@/components/alerts/alerts-view";
import type { AlertCompany } from "@/components/alerts/parts";
import type { MarketInfo } from "@/components/alerts/summary";
import registry from "@/data/registry.json";
import { PENDING_TTL_MS } from "@/lib/alerts/repo";
import type { Asset } from "@/lib/domain/types";
import { type BoardLoad, loadBoard } from "@/lib/queries/load-board";
import { loadMarketSessions } from "@/lib/queries/session";
import { pageMetadata } from "@/lib/share/metadata";
import "./alerts.css";

export const metadata: Metadata = pageMetadata({
  title: "Alerts",
  description: "Personal Telegram alerts when a company you follow or hold trades away from its real price while the market is open.",
  path: "/alerts",
});

const INFO = (
  <>
    <h4>Personal alerts on Telegram</h4>
    <ul>
      <li>One rule covers your watchlist and a wallet you hold. It fires per company, only while the US market is open and the gap is tradable, then re-arms once the gap closes.</li>
      <li>
        Connect opens the Parallax bot. Tap <b>Start</b> within {Math.round(PENDING_TTL_MS / 60_000)} minutes. No account needed; a wallet is read only.
      </li>
      <li>
        <code>/stop</code> in Telegram or Delete everything here removes all data for the chat.
      </li>
      <li>One-off token alerts can require a fillable size or open a prefilled ticket. Funds never move until you sign.</li>
    </ul>
  </>
);

function companies(board: BoardLoad): AlertCompany[] {
  const rows = new Map(board.status === "ok" ? board.rows.map((row) => [row.mint, row]) : []);
  return (registry as Asset[])
    .filter((asset) => asset.referenceSymbol !== null && asset.tokens.length > 0)
    .map((asset) => {
      const tokens = asset.tokens
        .map((token) => {
          const row = rows.get(token.mint);
          const noRef = !row || row.gapPct == null || row.verdict == null || row.driftReason === "implausible_gap" || !!row.listedAs;
          return {
            mint: token.mint,
            symbol: token.symbol,
            issuer: token.issuerName,
            liq: row?.liquidityUsd ?? 0,
            image: row?.image ?? null,
            gapPct: noRef ? null : row.gapPct,
            tradable: !noRef && row.verdict === "premium",
          };
        })
        .sort((a, b) => b.liq - a.liq);
      return {
        rwaId: asset.rwaId,
        ticker: asset.ticker,
        name: asset.name,
        image: tokens.find((token) => token.image)?.image ?? null,
        liq: tokens.reduce((sum, token) => sum + token.liq, 0),
        issuers: [...new Set(tokens.map((token) => token.issuer))],
        tokens: tokens.map(({ mint, symbol, issuer, gapPct, tradable }) => ({ mint, symbol, issuer, gapPct, tradable })),
      };
    })
    .sort((a, b) => b.liq - a.liq);
}

async function AlertsContent() {
  await connection();
  const [board, sessions] = await Promise.all([loadBoard(), loadMarketSessions()]);
  const market: MarketInfo | null = sessions ? { open: sessions.equities.session === "open", nextOpenAt: sessions.equities.nextOpenAt } : null;
  return <AlertsView companies={companies(board)} market={market} boardOk={board.status === "ok"} asOf={board.now} />;
}

export default function AlertsPage() {
  return (
    <>
      <TopBar title="Alerts" info={INFO} />
      <div className="s-alr">
        <Suspense
          fallback={
            <div className="wrap" aria-busy="true">
              <div className="card skel-card" />
              <div className="card skel-card side-sk" />
            </div>
          }
        >
          <AlertsContent />
        </Suspense>
      </div>
      <PageKeysFoot sources={["coingecko", "finnhub", "jupiter"]} />
    </>
  );
}
