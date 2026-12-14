import Link from "next/link";
import type { CSSProperties } from "react";
import { formatPct, formatUsd } from "@/lib/format";
import type { LandingData } from "@/lib/queries/load-landing";
import { CompanyLogo } from "./company-logo";
import { Reveal } from "./reveal";
import { etClock } from "./week-time";
import "./sections.css";

const STAR = "M20 4 L23 16 L36 20 L23 24 L20 36 L17 24 L4 20 L17 16 Z";

export function FinalCta({ data }: { data: LandingData }) {
  return (
    <div className="wrap">
      <Reveal as="section" className="final reveal">
        <div className="fcopy">
          <span className="flive">
            <span className="dot" />
            Live now
          </span>
          <h2>See every gap, live.</h2>
          <p>Open the terminal. No sign-up, no wallet needed to look.</p>
          <div className="fctas">
            <Link className="btn white" href="/markets">
              Open the terminal <span className="arr">→</span>
            </Link>
            <a className="btn ghost" href="#how">
              How it works
            </a>
          </div>
          <div className="fstats">
            <span>
              <b>{data.companies.toLocaleString("en-US")}</b> companies
            </span>
            <span>
              <b>{data.tokens.toLocaleString("en-US")}</b> tokens
            </span>
            <span>
              <b>{data.issuers.length}</b> issuers
            </span>
            <span>
              priced every <b>minute</b>
            </span>
          </div>
        </div>
        <svg
          className="scrib lite"
          viewBox="0 0 40 40"
          style={{ left: "calc(100% - 520px)", top: 40, width: 20, height: 20, "--dl": "400ms", "--dur": "600ms" } as CSSProperties}
          aria-hidden
        >
          <path pathLength={1} d={STAR} />
        </svg>
        <svg
          className="scrib lite"
          viewBox="0 0 40 40"
          style={{ left: "calc(100% - 92px)", top: 26, width: 14, height: 14, "--dl": "650ms", "--dur": "600ms" } as CSSProperties}
          aria-hidden
        >
          <path pathLength={1} d={STAR} />
        </svg>
        <span className="hand dd-fin-t" style={{ "--dl": "900ms" } as CSSProperties} aria-hidden>
          refreshes every minute
        </span>
        <svg className="scrib lite dd-fin" viewBox="0 0 70 50" style={{ "--dl": "500ms" } as CSSProperties} aria-hidden>
          <path pathLength={1} d="M6 8 C 30 2, 56 12, 60 40 M60 40 L 52 30 M60 40 L 66 29" />
        </svg>
        <div className="board">
          <div className="bh">
            <b>Biggest gaps right now</b>
            <span>{data.recordedAt === null ? "awaiting first price" : etClock(data.recordedAt).label}</span>
          </div>
          {data.widest.length === 0 ? (
            <p className="bempty">No priced gaps yet. They appear once a token and its real share both have a fresh price.</p>
          ) : (
            data.widest.map((row, k) => {
              const dir = row.gapPct >= 0 ? "up" : "down";
              return (
                <div key={row.mint} className="br" style={{ "--k": k } as CSSProperties}>
                  <CompanyLogo ticker={row.ticker} image={row.image} />
                  <span className="bn">
                    <b>{row.name}</b>
                    <small>
                      {row.ticker} · {formatUsd(row.realPrice)} → <em>{formatUsd(row.tokenPrice)}</em>
                    </small>
                  </span>
                  <span className={`bp ${dir}`}>
                    {row.gapPct >= 0 ? "▲" : "▼"} {formatPct(row.gapPct)}
                  </span>
                </div>
              );
            })
          )}
        </div>
      </Reveal>
    </div>
  );
}
