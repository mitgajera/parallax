import type { Metadata } from "next";
import { PageKeysFoot, TopBar } from "@/components/app/top-bar";
import { TERMS_VERSION } from "@/lib/terms";
import { pageMetadata } from "@/lib/share/metadata";
import "./terms.css";

export const metadata: Metadata = pageMetadata({
  title: "Terms and risks",
  description: "What Parallax is, what it is not, and the risks of trading tokenized stocks on Solana.",
  path: "/terms",
});


const SECTIONS: { title: string; points: string[] }[] = [
  {
    title: "What Parallax is",
    points: [
      "A free, read-mostly terminal that compares tokenized stock prices on Solana with the real share price.",
      "Parallax never holds your funds or keys. Every live trade is a Jupiter swap that your own wallet signs.",
      "Paper mode is on by default and signs nothing.",
    ],
  },
  {
    title: "Not financial advice",
    points: [
      "Nothing here is investment, legal or tax advice, or a recommendation to buy or sell.",
      "Gaps, forecasts and scores are informational and can be wrong, late or missing.",
    ],
  },
  {
    title: "Who can trade live",
    points: [
      "Tokenized stocks are not offered to people in the United States, United Kingdom, Canada, Australia or sanctioned countries. Live trading is blocked there.",
      "You confirm you are not in a restricted region and are allowed to hold these tokens where you live.",
    ],
  },
  {
    title: "Risks",
    points: [
      "Tokens can trade away from the real share price, especially while the stock market is closed.",
      "Liquidity can be thin. Large orders can move the price and slippage can be worse than quoted.",
      "Each token depends on its issuer, its custodian and the Solana network. Any of them can fail, pause or freeze tokens.",
      "Tokenized stocks usually carry no voting rights and may not pass through every corporate action.",
      "Transactions on Solana are final. Check what your wallet shows before you sign.",
    ],
  },
  {
    title: "Email login",
    points: [
      "Email login creates a self-custodial Solana wallet through Privy. You are responsible for keeping access to it.",
      "Alerts sent through Telegram are informational and never trade on their own.",
    ],
  },
];

export default function TermsPage() {
  return (
    <>
      <TopBar title="Terms and risks" />
      <article className="terms">
        <p className="terms-lead">Short version: Parallax shows data, your wallet signs every trade, and tokenized stocks carry real risk.</p>
        {SECTIONS.map((section) => (
          <section key={section.title}>
            <h2>{section.title}</h2>
            <ul>
              {section.points.map((point) => (
                <li key={point}>{point}</li>
              ))}
            </ul>
          </section>
        ))}
        <p className="terms-v">Version {TERMS_VERSION}</p>
      </article>
      <PageKeysFoot advice />
    </>
  );
}
