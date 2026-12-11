"use client";

import { useRouter } from "next/navigation";
import { type KeyboardEvent, useEffect, useMemo, useRef, useState } from "react";
import { type PaletteAsset, searchPalette } from "@/lib/palette/search";
import { Icon, type IconName } from "./icons";
import { Logo } from "./logo";
import { setTheme, usePageKeys, useTheme } from "./stores";
import { toast } from "./toast";

export const SCREENS = [
  { key: "m", href: "/markets", label: "Markets", icon: "markets" },
  { key: "o", href: "/opportunities", label: "Opportunities", icon: "opportunities" },
  { key: "w", href: "/weekend", label: "Weekend Signal", icon: "weekend" },
  { key: "r", href: "/radar", label: "Radar", icon: "radar" },
  { key: "i", href: "/issuers", label: "Issuers", icon: "issuers" },
  { key: "h", href: "/holdings", label: "Holdings", icon: "holdings" },
  { key: "a", href: "/alerts", label: "Alerts", icon: "alerts" },
] as const satisfies readonly { key: string; href: string; label: string; icon: IconName }[];

interface Entry {
  id: string;
  group: "Companies" | "Trade" | "Go to" | "Actions";
  label: string;
  hint: string;
  lead: { ticker: string } | { icon: IconName };
  keys?: string;
  run: () => void;
}

const isTyping = (target: EventTarget | null) =>
  target instanceof HTMLElement && (target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName));

export function CommandMenu({ index, onToggleSide }: { index: PaletteAsset[]; onToggleSide: () => void }) {
  const router = useRouter();
  const theme = useTheme();
  const pageKeys = usePageKeys();
  const [open, setOpen] = useState(false);
  const [sheet, setSheet] = useState(false);
  const [query, setQuery] = useState("");
  const [sel, setSel] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const from = useRef<HTMLElement | null>(null);
  const tickers = useMemo(() => new Map(index.map(([rwaId, ticker]) => [rwaId, ticker])), [index]);

  const entries = useMemo<Entry[]>(() => {
    const go = (href: string) => () => router.push(href);
    const actions: Entry[] = [
      { id: "theme", group: "Actions", label: theme === "dark" ? "Switch to light theme" : "Switch to dark theme", hint: "theme appearance", lead: { icon: theme === "dark" ? "sun" : "moon" }, run: () => setTheme(theme === "dark" ? "light" : "dark") },
      { id: "side", group: "Actions", label: "Toggle sidebar", hint: "collapse expand", lead: { icon: "menu" }, keys: "[", run: onToggleSide },
      { id: "watch", group: "Actions", label: "Show watchlist", hint: "starred favourites", lead: { icon: "watchlist" }, run: go("/markets?view=watchlist") },
      { id: "copy", group: "Actions", label: "Copy link to this page", hint: "share url", lead: { icon: "arrow" }, run: () => { navigator.clipboard?.writeText(location.href); toast("Link copied"); } },
      { id: "keys", group: "Actions", label: "Keyboard shortcuts", hint: "help keys", lead: { icon: "info" }, keys: "?", run: () => setSheet(true) },
    ];
    const q = query.trim().toLowerCase();
    const matchAction = (a: Entry) => !q || `${a.label} ${a.hint}`.toLowerCase().includes(q);
    const found = searchPalette(query, index)
      .filter((item) => item.kind !== "alert")
      .map((item): Entry => {
        const rwaId = item.id.split(":")[1] ?? "";
        const screen = SCREENS.find((s) => s.href === item.href);
        const ticker = tickers.get(rwaId);
        return {
          id: item.id,
          group: item.kind === "asset" ? "Companies" : item.kind === "trade" ? "Trade" : "Go to",
          label: item.label,
          hint: item.hint,
          lead: item.kind === "page" ? { icon: screen?.icon ?? "arrow" } : ticker ? { ticker } : { icon: "trade" },
          keys: screen ? `G ${screen.key.toUpperCase()}` : undefined,
          run: go(item.href),
        };
      });
    const order: Entry["group"][] = ["Companies", "Trade", "Go to", "Actions"];
    return [...found, ...actions.filter(matchAction)].sort((a, b) => order.indexOf(a.group) - order.indexOf(b.group));
  }, [query, index, tickers, theme, router, onToggleSide]);

  const active = Math.min(sel, Math.max(0, entries.length - 1));

  useEffect(() => {
    list.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: "nearest" });
  }, [active, open]);

  useEffect(() => {
    let chord = 0;
    function onKey(event: globalThis.KeyboardEvent) {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        if (open) close();
        else show();
        return;
      }
      if (event.key === "Escape" && sheet) {
        setSheet(false);
        return;
      }
      if (open || isTyping(event.target) || event.metaKey || event.ctrlKey || event.altKey) return;
      if (event.key === "?") {
        event.preventDefault();
        setSheet((v) => !v);
      } else if (event.key === "[") {
        onToggleSide();
      } else if (event.key.toLowerCase() === "g") {
        chord = Date.now();
      } else if (Date.now() - chord < 1200) {
        chord = 0;
        const screen = SCREENS.find((s) => s.key === event.key.toLowerCase());
        if (screen) {
          event.preventDefault();
          router.push(screen.href);
        }
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  function show() {
    from.current = document.activeElement as HTMLElement | null;
    setQuery("");
    setSel(0);
    setOpen(true);
    window.setTimeout(() => input.current?.focus(), 10);
  }

  function close() {
    setOpen(false);
    from.current?.focus();
  }

  function pick(entry: Entry | undefined) {
    if (!entry) return;
    close();
    entry.run();
  }

  function onInputKey(event: KeyboardEvent<HTMLInputElement>) {
    if (!entries.length) return;
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      const step = event.key === "ArrowDown" ? 1 : -1;
      setSel((active + step + entries.length) % entries.length);
    } else if (event.key === "Enter") {
      event.preventDefault();
      pick(entries[active]);
    } else if (event.key === "Escape") {
      event.preventDefault();
      close();
    }
  }

  let lastGroup = "";
  return (
    <>
      <button type="button" className="search" onClick={show} aria-haspopup="dialog">
        <Icon name="search" />
        Search
        <kbd>⌘K</kbd>
      </button>
      <div className={`cmdk${open ? " on" : ""}`} onClick={(e) => e.target === e.currentTarget && close()} inert={!open}>
        <div className="cmdk-box" role="dialog" aria-modal="true" aria-label="Command menu">
          <label className="cmdk-in">
            <Icon name="search" />
            <input
              ref={input}
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setSel(0);
              }}
              onKeyDown={onInputKey}
              placeholder="Search companies, tickers, screens or actions"
              autoComplete="off"
              spellCheck={false}
              role="combobox"
              aria-expanded={open}
              aria-controls="cmdk-list"
              aria-activedescendant={entries[active] ? `cmdk-${active}` : undefined}
            />
            <kbd>Esc</kbd>
          </label>
          <div ref={list} className="cmdk-l" id="cmdk-list" role="listbox">
            {entries.length === 0 && <div className="cmdk-e">No matches for “{query}”</div>}
            {entries.map((entry, n) => {
              const head = entry.group !== lastGroup;
              lastGroup = entry.group;
              return (
                <div key={entry.id} style={{ display: "contents" }}>
                  {head && <div className="cmdk-h">{entry.group}</div>}
                  <button
                    type="button"
                    id={`cmdk-${n}`}
                    className="cmdk-i"
                    role="option"
                    aria-selected={n === active}
                    tabIndex={-1}
                    onMouseMove={() => n !== active && setSel(n)}
                    onClick={() => pick(entry)}
                  >
                    {"ticker" in entry.lead ? (
                      <Logo ticker={entry.lead.ticker} size={22} />
                    ) : (
                      <span className="cmdk-ic">
                        <Icon name={entry.lead.icon} />
                      </span>
                    )}
                    <span className="cmdk-t">{entry.label}</span>
                    <span className="cmdk-r">
                      {entry.keys?.split(" ").map((k) => <kbd key={k}>{k}</kbd>) ?? <span className="dim">{entry.hint}</span>}
                    </span>
                  </button>
                </div>
              );
            })}
          </div>
          <div className="cmdk-f">
            <span>
              <kbd>↑</kbd>
              <kbd>↓</kbd> move
            </span>
            <span>
              <kbd>↵</kbd> open
            </span>
            <span>
              <kbd>?</kbd> shortcuts
            </span>
            <span className="r">Data by CoinGecko</span>
          </div>
        </div>
      </div>
      <div className={`cmdk sheet${sheet ? " on" : ""}`} onClick={(e) => e.target === e.currentTarget && setSheet(false)} inert={!sheet}>
        <div className="cmdk-box sh-box" role="dialog" aria-modal="true" aria-label="Keyboard shortcuts">
          <div className="sh-h">
            <b>Keyboard shortcuts</b>
            <button type="button" className="x" aria-label="Close" onClick={() => setSheet(false)}>
              <Icon name="close" />
            </button>
          </div>
          <div className="sh-c">
            <div>
              <h4>Everywhere</h4>
              <KeyRow keys="⌘ K" label="Command menu" />
              <KeyRow keys="?" label="This list" />
              <KeyRow keys="[" label="Collapse sidebar" />
              <KeyRow keys="Esc" label="Close" />
              <h4>Go to</h4>
              {SCREENS.map((s) => (
                <KeyRow key={s.key} keys={`G ${s.key.toUpperCase()}`} label={s.label} />
              ))}
            </div>
            <div>
              <h4>This page</h4>
              {pageKeys.length ? pageKeys.map(([k, label]) => <KeyRow key={k} keys={k} label={label} />) : <p className="sh-n">No page shortcuts.</p>}
            </div>
          </div>
        </div>
      </div>
    </>
  );
}

function KeyRow({ keys, label }: { keys: string; label: string }) {
  return (
    <div className="kr">
      <span>{label}</span>
      <span>
        {keys.split(" ").map((k) => (
          <kbd key={k}>{k}</kbd>
        ))}
      </span>
    </div>
  );
}
