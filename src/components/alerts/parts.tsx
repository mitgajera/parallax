"use client";

import { useId, useMemo, useState } from "react";
import { pct, isUp } from "@/components/app/fmt";
import { IssuerLogo, Logo } from "@/components/app/logo";
import { Roll } from "@/components/app/roll";

export interface AlertToken {
  mint: string;
  symbol: string;
  issuer: string;
  gapPct: number | null;
  tradable: boolean;
}

export interface AlertCompany {
  rwaId: string;
  ticker: string;
  name: string;
  image: string | null;
  liq: number;
  issuers: string[];
  tokens: AlertToken[];
}

const LIQUID = 25_000;
const MAX_MATCHES = 8;

export function matches(companies: AlertCompany[], query: string): AlertCompany[] {
  const q = query.trim().toLowerCase();
  if (!q) return companies.filter((c) => c.liq >= LIQUID).slice(0, MAX_MATCHES);
  return companies
    .map((c) => {
      const t = c.ticker.toLowerCase();
      const n = c.name.toLowerCase();
      const rank =
        t === q ? 0 : t.startsWith(q) ? 1 : n.startsWith(q) ? 2 : n.includes(q) || c.tokens.some((k) => k.symbol.toLowerCase().startsWith(q)) ? 3 : -1;
      return { c, rank };
    })
    .filter((x) => x.rank >= 0)
    .sort((a, b) => a.rank - b.rank || b.c.liq - a.c.liq)
    .slice(0, MAX_MATCHES)
    .map((x) => x.c);
}

export const logoSrc = (c: AlertCompany) => c.image ?? (c.tokens[0] ? `/api/logo/${encodeURIComponent(c.tokens[0].mint)}` : null);

export function Gap({ gap, tradable, className }: { gap: number; tradable: boolean; className?: string }) {
  const up = isUp(gap);
  return (
    <span className={`gp ${up ? "up" : "down"}${tradable ? "" : " drift"}${className ? ` ${className}` : ""}`}>
      <span aria-hidden>{up ? "▲" : "▼"}</span> <Roll value={pct(gap)} />
      <span className="sr">{tradable ? ", tradable" : ", drift while the market is closed"}</span>
    </span>
  );
}

export function Picker({
  id,
  companies,
  onPick,
  error,
  errorId,
  inputRef,
  hideKey = false,
}: {
  id: string;
  companies: AlertCompany[];
  onPick(c: AlertCompany): void;
  error: string;
  errorId: string;
  inputRef?: React.RefObject<HTMLInputElement | null>;
  hideKey?: boolean;
}) {
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const list = useMemo(() => matches(companies, query), [companies, query]);
  const lb = useId();
  const at = Math.min(active, list.length - 1);

  return (
    <div className={`cb${open ? " open" : ""}`}>
      <svg className="ico" viewBox="0 0 16 16" aria-hidden>
        <circle cx="7" cy="7" r="4.6" />
        <path d="M10.5 10.5 14 14" />
      </svg>
      <input
        ref={inputRef}
        className="inp"
        id={id}
        type="text"
        role="combobox"
        aria-autocomplete="list"
        aria-expanded={open}
        aria-controls={lb}
        aria-activedescendant={open && at >= 0 ? `${lb}-${at}` : undefined}
        aria-describedby={errorId}
        aria-invalid={error ? true : undefined}
        autoComplete="off"
        placeholder="Search a ticker or name"
        value={query}
        onFocus={() => {
          setActive(-1);
          setOpen(true);
        }}
        onChange={(e) => {
          setQuery(e.target.value);
          setActive(0);
          setOpen(true);
        }}
        onBlur={() => setOpen(false)}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown" || e.key === "ArrowUp") {
            e.preventDefault();
            setOpen(true);
            const next = Math.max(0, Math.min(list.length - 1, at + (e.key === "ArrowDown" ? 1 : -1)));
            setActive(next);
            document.getElementById(`${lb}-${next}`)?.scrollIntoView({ block: "nearest" });
          } else if (e.key === "Enter") {
            e.preventDefault();
            if (list[at]) {
              onPick(list[at]);
              setQuery("");
            }
          } else if (e.key === "Escape" && open) {
            e.stopPropagation();
            setOpen(false);
          }
        }}
      />
      {inputRef && !hideKey && <kbd aria-hidden>/</kbd>}
      <ul className="lb" id={lb} role="listbox" aria-label="Companies">
        {list.length ? (
          list.map((c, i) => (
            <li
              key={c.rwaId}
              id={`${lb}-${i}`}
              role="option"
              aria-selected={i === at}
              onMouseDown={(e) => {
                e.preventDefault();
                onPick(c);
                setQuery("");
              }}
            >
              <Logo ticker={c.ticker} image={logoSrc(c)} size={26} />
              <span className="nm">
                <b>{c.name}</b>
                <em>{c.ticker}</em>
              </span>
              <span className="iss">
                {c.issuers.slice(0, 3).map((name) => (
                  <IssuerLogo key={name} name={name} size={16} />
                ))}
              </span>
            </li>
          ))
        ) : (
          <li className="none" role="option" aria-disabled="true" aria-selected={false}>
            No verified token matches
          </li>
        )}
      </ul>
    </div>
  );
}

export function Quick({ values, current, label, format, onPick }: { values: number[]; current: string; label: string; format(v: number): React.ReactNode; onPick(v: number): void }) {
  return (
    <div className="quick" role="group" aria-label={label}>
      {values.map((v) => (
        <button key={v} type="button" aria-pressed={String(v) === current} onClick={() => onPick(v)}>
          {format(v)}
        </button>
      ))}
    </div>
  );
}
