"use client";

import Link from "next/link";
import { type ReactNode, useEffect, useId, useRef, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { useAccount } from "./account";
import { WalletAvatar } from "./avatar";
import { etTime } from "./fmt";
import { Icon } from "./icons";
import { sampleEveryMinutes } from "@/lib/recorder/cadence";
import { toggleSide, useNow, usePricedAt } from "./stores";

export interface TopBarProps {
  title: string;
  crumbs?: readonly (readonly [label: string, href: string])[];
  info?: ReactNode;
}

const LIVE_MAX_S = 180;
// Outside the regular session the recorder runs every few minutes, so allow one full slot plus a margin.
function liveMaxSeconds(now: number): number {
  const every = Math.max(sampleEveryMinutes(now), sampleEveryMinutes(now - LIVE_MAX_S * 1000));
  return every === 1 ? LIVE_MAX_S : (every + 3) * 60;
}

function Priced() {
  const at = usePricedAt();
  const now = useNow(at ?? 0);
  if (at == null) return null;
  const seconds = Math.max(0, Math.round((now - at) / 1000));
  const live = seconds <= liveMaxSeconds(now);
  const ago = seconds < 5400 ? `${Math.round(seconds / 60)}m` : `${Math.round(seconds / 3600)}h`;
  return (
    <div className={`live${live ? "" : " stale"}`} title={`Last priced ${etTime(at)} ET`}>
      <span className="ldot" />
      <span>{live ? "Live" : `Delayed · ${ago} ago`}</span>
    </div>
  );
}

function AccountChip() {
  const { address } = useAccount();
  if (!address) return null;
  return (
    <Link className="acct" href="/profile" aria-label="Wallet connected. Open profile" title={`Connected · ${address}`}>
      <WalletAvatar seed={address} size={22} />
      <i className="cdot" aria-hidden />
    </Link>
  );
}

const ET_CLOCK = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false });
const ET_DAY = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", weekday: "short" });

function EtClock() {
  const now = useNow(0);
  if (!now) return <span className="etc" aria-hidden />;
  const at = new Date(now);
  return (
    <time className="etc" dateTime={at.toISOString()} title="New York time (ET), the market clock Parallax follows">
      <span className="etc-d">{ET_DAY.format(at)}</span>
      {ET_CLOCK.format(at)}
      <span className="etc-z">ET</span>
    </time>
  );
}

const noop = () => () => {};

function InfoPopover({ title, children }: { title: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);
  const button = useRef<HTMLButtonElement>(null);
  const pop = useRef<HTMLDivElement>(null);
  const id = useId();

  const host = useSyncExternalStore(noop, () => document.querySelector<HTMLElement>(".pp"), () => null);

  useEffect(() => {
    if (!open) return;
    const place = () => {
      const b = button.current;
      const p = pop.current;
      if (!b || !p || window.innerWidth <= 860) return setPos(null);
      const r = b.getBoundingClientRect();
      setPos({ left: Math.max(8, Math.min(r.left - 8, window.innerWidth - p.offsetWidth - 8)), top: r.bottom + 10 });
    };
    place();
    const onDown = (e: PointerEvent) => {
      const t = e.target as Node;
      if (!button.current?.contains(t) && !pop.current?.contains(t)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setOpen(false);
        button.current?.focus();
      }
    };
    window.addEventListener("resize", place);
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("resize", place);
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <span className={`info-w${open ? " on" : ""}`}>
      <button ref={button} type="button" className="info-b" aria-label={`How ${title} works`} aria-expanded={open} aria-controls={id} onClick={() => setOpen((v) => !v)}>
        <Icon name="info" />
      </button>
      {host &&
        createPortal(
          <div ref={pop} id={id} className={`info${open ? " on" : ""}`} role="dialog" aria-label={`How ${title} works`} style={pos ?? undefined} inert={!open}>
            {children}
          </div>,
          host,
        )}
    </span>
  );
}

export function TopBar({ title, crumbs = [], info }: TopBarProps) {
  return (
    <header className="top">
      <div className="crumb">
        <button type="button" className="burger" aria-label="Open menu" onClick={toggleSide}>
          <Icon name="menu" />
        </button>
        {crumbs.map(([label, href]) => (
          <span key={href} style={{ display: "contents" }}>
            <Link className="cr" href={href}>
              {label}
            </Link>
            <span className="cs" aria-hidden>
              /
            </span>
          </span>
        ))}
        <h1 style={{ font: "inherit", margin: 0 }}>{title}</h1>
        {info && <InfoPopover title={title}>{info}</InfoPopover>}
      </div>
      <div className="top-r">
        <EtClock />
        <Priced />
        <AccountChip />
      </div>
    </header>
  );
}

const SOURCES = {
  coingecko: { name: "Coingecko", href: "https://www.coingecko.com", domain: "coingecko.com" },
  finnhub: { name: "Finnhub", href: "https://finnhub.io", domain: "finnhub.io" },
  jupiter: { name: "Jupiter", href: "https://jup.ag", domain: "jup.ag" },
  solana: { name: "Solana", href: "https://solana.com", domain: "solana.com" },
  kamino: { name: "Kamino", href: "https://kamino.finance", domain: "kamino.finance" },
} as const;

export type Source = keyof typeof SOURCES;

export function PageKeysFoot({ sources = ["coingecko", "finnhub"], advice = false }: { sources?: Source[]; advice?: boolean }) {
  return (
    <footer className="keys">
      <span className="hint">
        <kbd>?</kbd> shortcuts
      </span>
      <span className="attr">
        <span className="lbl">Data by</span>
        {sources.map((key) => {
          const source = SOURCES[key];
          return (
            <a key={key} className="src" href={source.href} target="_blank" rel="noopener noreferrer">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={`https://www.google.com/s2/favicons?domain=${source.domain}&sz=64`} alt="" width={16} height={16} referrerPolicy="no-referrer" />
              {source.name}
            </a>
          );
        })}
        {advice && (
          <Link className="nfa" href="/terms">
            Not financial advice
          </Link>
        )}
      </span>
    </footer>
  );
}
