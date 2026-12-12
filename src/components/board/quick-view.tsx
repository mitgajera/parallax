"use client";

import Link from "next/link";
import { useEffect, useRef } from "react";
import { compactUsd, pct, usd, isUp } from "@/components/app/fmt";
import { Logo } from "@/components/app/logo";
import { Roll } from "@/components/app/roll";
import { verdictView } from "@/lib/verdict";
import { BigGapChart } from "./gap-sparkline";
import { type Company, classLabel } from "./markets-model";
import { ArrowIcon, StarIcon, TokenRows } from "./market-rows";
import "./quick-view.css";

interface QuickViewProps {
  company: Company | null;
  now: number;
  starred: boolean;
  onStar: () => void;
  onClose: () => void;
}

export function QuickView({ company, now, starred, onStar, onClose }: QuickViewProps) {
  const panel = useRef<HTMLElement>(null);
  const returnTo = useRef<HTMLElement | null>(null);
  const open = company !== null;
  const close = useRef(onClose);

  useEffect(() => {
    close.current = onClose;
  });

  useEffect(() => {
    if (!open) return;
    returnTo.current = document.activeElement as HTMLElement | null;
    const frame = requestAnimationFrame(() => panel.current?.querySelector<HTMLElement>(".x")?.focus({ preventScroll: true }));
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        close.current();
      } else if (event.key === "Tab" && panel.current) {
        const items = [...panel.current.querySelectorAll<HTMLElement>("a[href], button:not([disabled])")];
        if (items.length === 0) return;
        const first = items[0];
        const last = items[items.length - 1];
        if (event.shiftKey && document.activeElement === first) {
          event.preventDefault();
          last.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault();
          first.focus();
        }
      }
    };
    document.addEventListener("keydown", onKey);
    return () => {
      cancelAnimationFrame(frame);
      document.removeEventListener("keydown", onKey);
      const back = returnTo.current;
      if (back && document.contains(back)) back.focus({ preventScroll: true });
    };
  }, [open]);

  return (
    <>
      <aside
        ref={panel}
        className={`drawer qv${open ? " on" : ""}`}
        role="dialog"
        aria-modal="true"
        aria-labelledby="qv-title"
        aria-hidden={!open}
        inert={!open}
      >
        {company && <Body company={company} now={now} starred={starred} onStar={onStar} onClose={onClose} />}
      </aside>
      <div className={`scrim${open ? " on" : ""}`} aria-hidden onClick={onClose} />
    </>
  );
}

function Body({ company, now, starred, onStar, onClose }: { company: Company; now: number; starred: boolean; onStar: () => void; onClose: () => void }) {
  const { group } = company;
  const tokens = group.tokens.length;
  const issuers = company.issuers.length;
  return (
    <div className="dr-in" key={company.rwaId}>
      <div className="dr-h">
        <Logo ticker={company.ticker} image={company.image} size={40} />
        <div>
          <b id="qv-title">{company.name}</b>
          <em>
            {company.ticker} · {classLabel(company.assetClass)}
          </em>
        </div>
        <button type="button" className="x" aria-label="Close quick view" onClick={onClose}>
          <svg viewBox="0 0 16 16" aria-hidden>
            <path d="m4 4 8 8M12 4l-8 8" />
          </svg>
        </button>
      </div>
      <div className="dr-n">
        <div>
          <small>Real share · Finnhub</small>
          <b>{company.real === null ? "–" : <Roll value={usd(company.real)} />}</b>
        </div>
        <div>
          <small>Token · per share</small>
          <b className="tokc">{company.tok === null ? "–" : <Roll value={usd(company.tok)} />}</b>
        </div>
        <div>
          <small>Gap · {company.gap === null ? company.noGapLabel.toLowerCase() : company.tradable ? "tradable" : "drift"}</small>
          <b className={company.gap === null ? "dim" : isUp(company.gap) ? "up" : "down"}>{company.gap === null ? "–" : <Roll value={pct(company.gap)} />}</b>
        </div>
      </div>
      <div className="dr-c">
        <div className="dr-ch">
          <span>Gap · last 72 hours</span>
          <span className="legs">
            <span className="leg">
              <i className="ob" />
              NYSE open
            </span>
            <span className="leg">
              <i className="nd" />
              No data
            </span>
          </span>
        </div>
        {company.gap === null ? <div className="nochart">No real-world price to compare against, so there is no gap to chart.</div> : <BigGapChart mints={historyMints(group)} now={now} />}
      </div>
      <div className="dr-t">
        <div className="dr-ch">
          <span>
            {tokens} token{tokens === 1 ? "" : "s"} · {issuers} issuer{issuers === 1 ? "" : "s"}
          </span>
          <span>Liquidity {compactUsd(company.liquidityUsd)}</span>
        </div>
        <TokenRows tokens={group.tokens} />
      </div>
      <div className="dr-a">
        <Link className="btn pri" href={`/trade/${encodeURIComponent(group.best.mint)}`}>
          Trade best token
          <ArrowIcon />
        </Link>
        <Link className="btn" href={`/asset/${encodeURIComponent(company.rwaId)}`}>
          Open asset page
        </Link>
        <button
          type="button"
          className={`btn icon${starred ? " on" : ""}`}
          aria-pressed={starred}
          aria-label={starred ? `Remove ${company.name} from watchlist` : `Add ${company.name} to watchlist`}
          onClick={onStar}
        >
          <StarIcon />
        </button>
      </div>
      <p className="dr-f">
        {company.tradable
          ? "The real market is open, so this gap can be traded."
          : company.gap === null
            ? "There is no live real-world price to compare this token with."
            : verdictView(group.best).detail}{" "}
        Data by CoinGecko.
      </p>
    </div>
  );
}

function historyMints(group: { best: { mint: string }; lead: { mint: string }; tokens: readonly { mint: string }[] }): string[] {
  return [...new Set([group.best.mint, group.lead.mint, ...group.tokens.map((token) => token.mint)])].slice(0, 4);
}
