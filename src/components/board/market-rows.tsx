"use client";

import Link from "next/link";
import type { CSSProperties, MouseEvent } from "react";
import { compactUsd, GapPill, usd } from "@/components/app/fmt";
import { IssuerLogo, Logo } from "@/components/app/logo";
import { Tick } from "@/components/app/roll";
import type { BoardRow } from "@/lib/queries/board";
import { verdictView } from "@/lib/verdict";
import type { GapPoint } from "./gap-chart-geometry";
import { RowSpark } from "./gap-sparkline";
import { TokenSpark } from "./token-spark";
import type { TokenSeries } from "@/lib/queries/token-series";
import { LIQUID_GROUP_USD } from "./board-model";
import { type Company, noGapLabel, shownGap, tokenPerShare } from "./markets-model";

export function StarIcon() {
  return (
    <svg viewBox="0 0 16 16" aria-hidden>
      <path d="m8 2.3 1.7 3.6 3.9.5-2.9 2.7.8 3.9L8 11.1 4.5 13l.8-3.9-2.9-2.7 3.9-.5z" />
    </svg>
  );
}

export function ArrowIcon() {
  return (
    <svg viewBox="0 0 16 16" aria-hidden>
      <path d="M5 11 11 5M6 5h5v5" />
    </svg>
  );
}

export function ChevronIcon() {
  return (
    <svg viewBox="0 0 16 16" aria-hidden>
      <path d="m4.5 6.5 3.5 3.5 3.5-3.5" />
    </svg>
  );
}

export function TokenRows({ tokens }: { tokens: readonly BoardRow[] }) {
  return tokens.map((token) => {
    const gap = shownGap(token);
    return (
      <div className="tk" key={token.mint}>
        <span className="tk-i">
          <IssuerLogo name={token.issuerName} size={20} />
          <b>{token.issuerName}</b>
          <em>{token.tokenSymbol}</em>
        </span>
        <span className="r mono">{tokenPerShare(token) === null ? usd(null) : <Tick value={usd(tokenPerShare(token))} num={tokenPerShare(token)} />}</span>
        <span className="r">{gap === null ? <span className="na">{noGapLabel(token)}</span> : <GapPill live gap={gap} tradable={verdictView(token).tradable} />}</span>
        <span className="r mono dim">{compactUsd(token.liquidityUsd)}</span>
        <Link className="trade" href={`/trade/${encodeURIComponent(token.mint)}`} aria-label={`Trade ${token.tokenSymbol} from ${token.issuerName}`}>
          Trade
          <ArrowIcon />
        </Link>
      </div>
    );
  });
}

interface CompanyRowProps {
  company: Company;
  index: number;
  now: number;
  points: readonly GapPoint[] | undefined;
  tok24: TokenSeries | undefined;
  starred: boolean;
  popStar: boolean;
  expanded: boolean;
  selected: boolean;
  onOpen: () => void;
  onStar: () => void;
  onExpand: () => void;
  onMenu: (event: MouseEvent) => void;
  onHover: (event: MouseEvent) => void;
  onLeave: () => void;
}

export function CompanyRow(props: CompanyRowProps) {
  const { company, index, starred, expanded, selected } = props;
  const extra = company.issuers.length - 4;
  return (
    <div className={`grp${expanded ? " ex" : ""}${selected ? " sel" : ""}`} data-id={company.rwaId} style={{ "--i": Math.min(index, 14) } as CSSProperties}>
      <div className="row" onClick={props.onOpen} onContextMenu={props.onMenu} onMouseMove={props.onHover} onMouseLeave={props.onLeave}>
        <button
          type="button"
          className={`star${starred ? " on" : ""}${props.popStar ? " bump" : ""}`}
          aria-label={starred ? `Remove ${company.name} from watchlist` : `Add ${company.name} to watchlist`}
          aria-pressed={starred}
          onClick={(event) => {
            event.stopPropagation();
            props.onStar();
          }}
        >
          <StarIcon />
        </button>
        <button type="button" className="co" aria-label={`Quick view ${company.name}`}>
          <Logo ticker={company.ticker} image={company.image} size={30} />
          <span className="nm">
            <b>{company.name}</b>
            <em>
              {company.ticker}
              {company.liquidityUsd < LIQUID_GROUP_USD ? <i className="thin" title="Under $25K liquidity: gaps here are not reliable">Thin</i> : null}
            </em>
          </span>
        </button>
        <span className="r mono" data-c="real">
          {company.real === null ? <span className="na">–</span> : <Tick value={usd(company.real)} num={company.real} />}
        </span>
        <span className="r mono tokc" data-c="tok">
          {company.tok === null ? <span className="na">–</span> : <Tick value={usd(company.tok)} num={company.tok} />}
        </span>
        <span className={`r${company.liquidityUsd < LIQUID_GROUP_USD ? " thin-gap" : ""}`} data-gap>
          {company.gap === null ? <span className="nref">{company.noGapLabel}</span> : <GapPill live gap={company.gap} tradable={company.tradable} />}
        </span>
        <span className="sp" data-c="tok24">
          {company.tok === null ? null : <TokenSpark series={props.tok24} />}
        </span>
        <span className="sp" data-c="spark">
          {company.gap === null ? null : <RowSpark points={props.points} now={props.now} />}
        </span>
        <span className="r hide-m iss" data-c="iss">
          {company.issuers.slice(0, 4).map((name) => (
            <IssuerLogo key={name} name={name} size={18} />
          ))}
          {extra > 0 && <em>+{extra}</em>}
        </span>
        <span className="r mono dim hide-m" data-c="liq">
          {compactUsd(company.liquidityUsd)}
        </span>
        <button
          type="button"
          className="chev"
          aria-label={expanded ? `Hide ${company.name} tokens` : `Show ${company.name} tokens`}
          aria-expanded={expanded}
          onClick={(event) => {
            event.stopPropagation();
            props.onExpand();
          }}
        >
          <ChevronIcon />
        </button>
      </div>
      <div className="tks" inert={!expanded}>
        <div className="tks-in">
          <TokenRows tokens={company.group.tokens} />
        </div>
      </div>
    </div>
  );
}
