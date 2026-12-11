import type { Metadata } from "next";
import { connection } from "next/server";
import { Suspense } from "react";
import { PageKeysFoot, TopBar } from "@/components/app/top-bar";
import { AlertsView } from "@/components/alerts/alerts-view";
import type { AlertCompany } from "@/components/alerts/parts";
import registry from "@/data/registry.json";
import { PENDING_TTL_MS } from "@/lib/alerts/repo";
import type { Asset } from "@/lib/domain/types";
import { loadBoard } from "@/lib/queries/load-board";
import "./alerts.css";

export const metadata: Metadata = {
  title: "Alerts",
  description: "Get a Telegram message when a tokenized stock trades away from the real price while the market is open, and the size can be filled.",
};

const INFO = (
  <>
    <h4>Alerts arrive on Telegram</h4>
    <ul>
      <li>Pick a token, a direction and a minimum gap. Add a size to also require that much to be fillable with a positive net edge on the last Jupiter quotes.</li>
      <li>
        Open the link in Telegram within {Math.round(PENDING_TTL_MS / 60_000)} minutes and tap <b>Start</b>. No account or wallet.
      </li>
      <li>You get one message with prices and a trade link, only while the US market is open and the gap is tradable. It re-arms once the gap closes.</li>
      <li>
        <b>Personal</b> covers your watchlist and a wallet you hold, with one trigger. A wallet is read only; <code>/stop</code> or Delete everything removes it.
      </li>
      <li>
        <b>Buy below real price</b> is non-custodial: the message opens a prefilled ticket and your funds never leave your wallet until you sign.
      </li>
    </ul>
  </>
);

async function companies(): Promise<AlertCompany[]> {
  await connection();
  const board = await loadBoard();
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
  return <AlertsView companies={await companies()} />;
}

export default function AlertsPage() {
  return (
    <>
      <TopBar title="Alerts" info={INFO} />
      <div className="s-alr">
        <Suspense fallback={<div className="wrap" aria-busy="true"><div className="card skel-card" /><div className="card skel-card sm" /></div>}>
          <AlertsContent />
        </Suspense>
      </div>
      <PageKeysFoot sources={["coingecko", "finnhub", "jupiter"]} />
    </>
  );
}
