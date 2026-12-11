"use client";

import Link from "next/link";
import { type ReactNode, useEffect, useId, useRef, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { etTime } from "./fmt";
import { Icon } from "./icons";
import { setTheme, toggleSide, useNow, usePricedAt, useTheme } from "./stores";

export interface TopBarProps {
  title: string;
  crumbs?: readonly (readonly [label: string, href: string])[];
  info?: ReactNode;
}

function Priced() {
  const at = usePricedAt();
  const now = useNow(at ?? 0);
  if (at == null) return null;
  const seconds = Math.max(0, Math.round((now - at) / 1000));
  const ago = seconds < 90 ? `${seconds}s` : seconds < 5400 ? `${Math.round(seconds / 60)}m` : `${Math.round(seconds / 3600)}h`;
  return (
    <div className={`live${seconds > 900 ? " stale" : ""}`}>
      <span className="ldot" />
      <span>
        Priced {ago} ago · {etTime(at)} ET
      </span>
    </div>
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
  const theme = useTheme();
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
        <Priced />
        <div className="theme" role="radiogroup" aria-label="Theme">
          {(["light", "dark"] as const).map((t) => (
            <button key={t} type="button" role="radio" aria-checked={theme === t} aria-label={t === "light" ? "Light" : "Dark"} onClick={() => setTheme(t)}>
              <Icon name={t === "light" ? "sun" : "moon"} />
            </button>
          ))}
        </div>
      </div>
    </header>
  );
}

export function PageKeysFoot({ attribution = "Data by CoinGecko · references from Finnhub" }: { attribution?: string }) {
  return (
    <footer className="keys">
      <span>
        <kbd>?</kbd> shortcuts
      </span>
      <span className="attr">{attribution}</span>
    </footer>
  );
}
