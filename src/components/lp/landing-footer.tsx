import Link from "next/link";
import type { LandingData } from "@/lib/queries/load-landing";
import { etClock } from "./week-time";
import "./sections.css";

const PRODUCT = [
  ["Markets", "/markets"],
  ["Opportunities", "/opportunities"],
  ["Weekend Signal", "/weekend"],
  ["Liquidation Radar", "/radar"],
  ["Issuers", "/issuers"],
] as const;

const PROOF = [
  ["Forecast receipts", "/weekend"],
  ["Stress test", "/radar"],
  ["How it works", "#how"],
] as const;

const DATA = [
  ["Coingecko", "https://www.coingecko.com"],
  ["Finnhub", "https://finnhub.io"],
  ["Jupiter", "https://jup.ag"],
  ["Kamino", "https://kamino.finance"],
] as const;

export function LandingFooter({ data }: { data: LandingData }) {
  return (
    <footer className="ft">
      <div className="wrap">
        <div className="ftop">
          <div className="fbrand">
            <Link className="fmark" href="/">
              <svg width="26" height="26" viewBox="0 0 26 26" aria-hidden>
                <circle cx="10" cy="13" r="8" fill="#0c0c10" />
                <circle cx="16" cy="13" r="8" fill="none" stroke="#5b3df5" strokeWidth="2.4" />
              </svg>
              Parallax
            </Link>
            <p>Every tokenized stock on Solana, priced against the real share.</p>
            <svg className="scrib faint dd-ft" viewBox="0 0 120 40" aria-hidden>
              <path pathLength={1} d="M4 28 C 20 4, 36 4, 34 20 C 32 34, 18 30, 26 18 C 36 4, 60 30, 80 20 C 92 14, 104 12, 116 18" />
            </svg>
            <span className="fstat">
              <i />
              {data.recordedAt === null ? (
                "Live · awaiting first price"
              ) : (
                <>
                  Live · priced <b>{etClock(data.recordedAt).label}</b>
                </>
              )}
            </span>
          </div>
          <nav className="fcols" aria-label="Footer">
            <div>
              <h4>Product</h4>
              {PRODUCT.map(([label, href]) => (
                <Link key={label} href={href}>
                  {label}
                </Link>
              ))}
            </div>
            <div>
              <h4>Proof</h4>
              {PROOF.map(([label, href]) => (
                <Link key={label} href={href}>
                  {label}
                </Link>
              ))}
            </div>
            <div>
              <h4>Data</h4>
              {DATA.map(([label, href]) => (
                <a key={label} href={href} target="_blank" rel="noopener noreferrer">
                  {label}
                </a>
              ))}
            </div>
          </nav>
        </div>
        <div className="fbot">
          <span>Data by Coingecko. Not financial advice.</span>
          <span>Built on Solana for Long Tail · 2026</span>
        </div>
      </div>
      <div className="fword" aria-hidden>
        <span>Parallax</span>
      </div>
    </footer>
  );
}
