import type { Metadata } from "next";
import { TopBar } from "@/components/app/top-bar";
import { HoldingsView } from "@/components/holdings/holdings-view";
import "./holdings.css";

export const metadata: Metadata = {
  title: "Holdings",
  description: "See any Solana wallet's tokenized stocks at token price and at the real price, and catch lookalike impostor tokens.",
};

const INFO = (
  <>
    <h4>What a wallet&apos;s tokenized stocks are really worth</h4>
    <ul>
      <li>
        <b>Token value</b>: each position at its token price, per underlying share, including the dividend multiplier.
      </li>
      <li>
        <b>Real value</b>: the same shares at the real share price.
      </li>
      <li>
        <b>Carried</b>: the difference. Outside market hours it is drift against the last close, not a tradable premium.
      </li>
      <li>
        <b>Lookalike check</b>: every token is matched against verified issuer mints; copies are flagged.
      </li>
    </ul>
  </>
);

export default function HoldingsPage() {
  return (
    <>
      <TopBar title="Holdings" info={INFO} />
      <div className="s-hold">
        <HoldingsView />
      </div>
      <footer className="keys">
        <span>Read only. Nothing to sign.</span>
        <span className="attr">Data by CoinGecko · references from Finnhub</span>
      </footer>
    </>
  );
}
