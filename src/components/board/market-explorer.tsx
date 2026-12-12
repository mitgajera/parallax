"use client";

import type { TokenSeries } from "@/lib/queries/token-series";
import { useRouter } from "next/navigation";
import { type CSSProperties, type MouseEvent, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { usePageShortcuts } from "@/components/app/page-keys";
import { toast } from "@/components/app/toast";
import { useWatchlist } from "@/components/watchlist";
import type { BoardRow } from "@/lib/queries/board";
import { verdictView } from "@/lib/verdict";
import { groupByAsset } from "./board-model";
import { setDisplay, useDisplay } from "./display-prefs";
import { type GapPoint, type PackedSeries, unpackHourly } from "./gap-chart-geometry";
import { CompanyRow } from "./market-rows";
import {
  CLASS_TABS,
  type ClassTab,
  type Company,
  type ColumnKey,
  type Direction,
  filterCompanies,
  issuerCounts,
  liveCompany,
  liveMints,
  sections,
  tabCounts,
  toCompany,
} from "./markets-model";
import { QuickView } from "./quick-view";
import { RowMenu } from "./row-menu";
import { LIVE_MAX_MINTS, useLivePrices } from "./use-live-prices";
import { DisplayIcon, DisplayPanel, FilterIcon, FilterPanel, Popover } from "./toolbar-popovers";

export type GapSeries = Record<string, PackedSeries>;
export type TokenSeriesMap = Record<string, TokenSeries>;

const PAGE = 60;
const NARROW = "(max-width: 1180px)";
const HOVER = "(hover: hover) and (pointer: fine)";
const SHORTCUTS = [
  ["J", "Next company"],
  ["K", "Previous company"],
  ["O", "Quick view"],
  ["↵", "Open asset page"],
  ["X", "Show tokens"],
  ["S", "Star"],
  ["/", "Filter companies"],
] as const;

function useMedia(query: string, fallback: boolean): boolean {
  return useSyncExternalStore(
    (notify) => {
      const list = window.matchMedia(query);
      list.addEventListener("change", notify);
      return () => list.removeEventListener("change", notify);
    },
    () => window.matchMedia(query).matches,
    () => fallback,
  );
}

function columnTemplate(cols: Record<ColumnKey, boolean>, narrow: boolean): string {
  const on = (key: ColumnKey) => cols[key] && !(narrow && (key === "iss" || key === "liq"));
  const parts = ["34px", "minmax(190px, 1.6fr)"];
  if (on("real")) parts.push(".8fr");
  if (on("tok")) parts.push(".8fr");
  parts.push(narrow ? "110px" : "120px");
  if (on("tok24")) parts.push(narrow ? "150px" : "170px");
  if (on("spark")) parts.push(narrow ? "120px" : "140px");
  if (on("iss")) parts.push("96px");
  if (on("liq")) parts.push("86px");
  parts.push("34px");
  return parts.join(" ");
}

function isTyping(target: EventTarget | null): boolean {
  return target instanceof HTMLElement && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName));
}

interface MarketExplorerProps {
  rows: BoardRow[];
  series: GapSeries | null;
  tokenSeries: TokenSeriesMap | null;
  now: number;
  initialTab: ClassTab;
  initialQuery: string;
  initialIssuer: string | null;
}

export function MarketExplorer({ rows, series, tokenSeries, now, initialTab, initialQuery, initialIssuer }: MarketExplorerProps) {
  const router = useRouter();
  const watchlist = useWatchlist();
  const prefs = useDisplay();
  const narrow = useMedia(NARROW, false);

  const [tab, setTab] = useState<ClassTab>(initialTab);
  const [query, setQuery] = useState(initialQuery);
  const [issuers, setIssuers] = useState<ReadonlySet<string>>(() => new Set(initialIssuer ? [initialIssuer] : []));
  const [direction, setDirection] = useState<Direction>(null);
  const [minGap, setMinGap] = useState(0);
  const [tradableOnly, setTradableOnly] = useState(false);
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(new Set());
  const [selId, setSelId] = useState<string | null>(null);
  const [quickId, setQuickId] = useState<string | null>(null);
  const [pop, setPop] = useState<"filter" | "display" | null>(null);
  const [menu, setMenu] = useState<{ id: string; x: number; y: number } | null>(null);
  const [tipId, setTipId] = useState<string | null>(null);
  const [popStar, setPopStar] = useState<string | null>(null);

  useEffect(
    () => () => {
      setQuickId(null);
      setMenu(null);
      setPop(null);
    },
    [],
  );
  const [showAll, setShowAll] = useState(false);

  const input = useRef<HTMLInputElement>(null);
  const seg = useRef<HTMLDivElement>(null);
  const ind = useRef<HTMLSpanElement>(null);
  const bar = useRef<HTMLDivElement>(null);
  const table = useRef<HTMLDivElement>(null);
  const tip = useRef<HTMLDivElement>(null);
  const lastGaps = useRef<Map<string, number | null> | null>(null);

  usePageShortcuts(SHORTCUTS);

  const companies = useMemo(() => groupByAsset(rows).map(toCompany), [rows]);
  const points = useMemo(() => {
    const out = new Map<string, GapPoint[]>();
    for (const [mint, packed] of Object.entries(series ?? {})) out.set(mint, unpackHourly(packed));
    return out;
  }, [series]);

  const visible = filterCompanies(companies, { tab, query, issuers, direction, minGap, tradableOnly, thin: prefs.thin, ordering: prefs.ordering }, watchlist.items);
  const counts = tabCounts(companies, prefs.thin, watchlist.items);
  const issuerList = issuerCounts(companies, prefs.thin);
  const parts = sections(showAll ? visible : visible.slice(0, PAGE), prefs.grouping);
  const order = parts.flatMap((part) => part.companies);
  const byId = new Map(companies.map((company) => [company.rwaId, company]));
  const selected = selId === null ? null : (order.find((company) => company.rwaId === selId) ?? null);
  const quickBase = quickId === null ? null : (byId.get(quickId) ?? null);
  const live = useLivePrices(liveMints(quickBase ? [quickBase, ...order] : order, quickBase ? new Set([...expanded, quickBase.rwaId]) : expanded, LIVE_MAX_MINTS));
  const quick = quickBase && liveCompany(quickBase, live);
  const menuCompany = menu === null ? null : (byId.get(menu.id) ?? null);
  const tipBase = tipId === null ? null : (byId.get(tipId) ?? null);
  const tipCompany = tipBase && liveCompany(tipBase, live);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    params.delete("view");
    params.delete("class");
    params.delete("q");
    params.delete("issuer");
    if (tab === "watchlist") params.set("view", "watchlist");
    else if (tab !== "all") params.set("class", tab);
    if (query.trim()) params.set("q", query.trim());
    const next = params.toString();
    const url = `${window.location.pathname}${next ? `?${next}` : ""}${window.location.hash}`;
    if (url !== `${window.location.pathname}${window.location.search}${window.location.hash}`) window.history.replaceState(window.history.state, "", url);
  }, [tab, query]);

  useLayoutEffect(() => {
    const place = () => {
      const active = seg.current?.querySelector<HTMLElement>('[aria-pressed="true"]');
      if (!active || !ind.current) return;
      ind.current.style.width = `${active.offsetWidth}px`;
      ind.current.style.transform = `translateX(${active.offsetLeft}px)`;
    };
    place();
    window.addEventListener("resize", place);
    return () => window.removeEventListener("resize", place);
  }, [tab, counts.all, counts.stock, counts.etf, counts.commodity, counts.watchlist]);

  useEffect(() => {
    const barEl = bar.current;
    const tableEl = table.current;
    if (!barEl || !tableEl) return;
    const observer = new ResizeObserver(() => tableEl.style.setProperty("--bar-h", `${barEl.offsetHeight}px`));
    observer.observe(barEl);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const next = new Map(companies.map((company) => [company.rwaId, company.gap]));
    const previous = lastGaps.current;
    lastGaps.current = next;
    if (!previous) return;
    for (const [id, gap] of next) {
      if (!previous.has(id) || previous.get(id) === gap) continue;
      const cell = document.querySelector<HTMLElement>(`.grp[data-id="${CSS.escape(id)}"] [data-gap]`);
      if (!cell) continue;
      cell.classList.remove("mk-flash");
      void cell.offsetWidth;
      cell.classList.add("mk-flash");
    }
  }, [companies]);

  useEffect(() => {
    const fromHash = () => {
      const match = window.location.hash.match(/^#co=(.+)$/);
      if (!match) return;
      const id = decodeURIComponent(match[1]);
      window.setTimeout(() => {
        setSelId(id);
        setQuickId(id);
      }, 250);
    };
    fromHash();
    window.addEventListener("hashchange", fromHash);
    return () => window.removeEventListener("hashchange", fromHash);
  }, []);

  function star(company: Company, silent = false) {
    const added = !watchlist.items.has(company.rwaId);
    watchlist.toggle(company.rwaId);
    setPopStar(added ? company.rwaId : null);
    if (!silent) toast(added ? `Added ${company.name} to your watchlist` : `Removed ${company.name} from your watchlist`, () => star(company, true));
  }

  function toggleExpanded(id: string) {
    setExpanded((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function openQuick(company: Company) {
    setTipId(null);
    setSelId(company.rwaId);
    setQuickId(company.rwaId);
  }

  function afterFilter() {
    setSelId(null);
    setShowAll(false);
  }

  function select(index: number) {
    if (order.length === 0) return;
    const next = order[Math.max(0, Math.min(order.length - 1, index))];
    setSelId(next.rwaId);
    document.querySelector(`.grp[data-id="${CSS.escape(next.rwaId)}"]`)?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }

  function openMenu(id: string, x: number, y: number) {
    setMenu({ id, x: Math.max(8, Math.min(x, window.innerWidth - 240)), y: Math.max(8, Math.min(y, window.innerHeight - 330)) });
  }

  function openMenuAtRow(company: Company) {
    const rect = document.querySelector(`.grp[data-id="${CSS.escape(company.rwaId)}"]`)?.getBoundingClientRect();
    if (rect) openMenu(company.rwaId, rect.left + 220, rect.top + 40);
  }

  const chord = useRef(0);
  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey) return;
      if (quickId !== null || menu !== null || pop !== null || document.querySelector(".pp .cmdk.on")) return;
      if (isTyping(event.target)) {
        if (event.key === "Escape" && event.target === input.current) input.current?.blur();
        return;
      }
      if (event.key.toLowerCase() === "g") {
        chord.current = Date.now();
        return;
      }
      if (Date.now() - chord.current < 1200) {
        chord.current = 0;
        return;
      }
      const index = selected ? order.indexOf(selected) : -1;
      const interactive = event.target instanceof HTMLElement && event.target.closest("a, button, [role=dialog], [role=menu]") !== null;
      if (event.key === "/") input.current?.focus();
      else if (event.key === "j") select(index + 1);
      else if (event.key === "k") select(index - 1);
      else if (event.key === "o" && selected) openQuick(selected);
      else if (event.key === "x" && selected) toggleExpanded(selected.rwaId);
      else if (event.key === "s" && selected) star(selected);
      else if (event.key === "Enter" && selected && !interactive) router.push(`/asset/${encodeURIComponent(selected.rwaId)}`);
      else if ((event.key === "ContextMenu" || (event.shiftKey && event.key === "F10")) && selected) openMenuAtRow(selected);
      else if (event.key === "Escape" && selected) setSelId(null);
      else return;
      event.preventDefault();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  function onHover(event: MouseEvent, company: Company) {
    const el = tip.current;
    if (!el || !window.matchMedia(HOVER).matches) return;
    if ((event.target as HTMLElement).closest("button:not(.co), .tks")) {
      if (tipId !== null) setTipId(null);
      return;
    }
    if (tipId !== company.rwaId) setTipId(company.rwaId);
    el.style.transform = `translate(${Math.min(event.clientX + 16, window.innerWidth - 240)}px, ${event.clientY + 18}px)`;
  }

  const chips: [key: "iss" | "dir" | "min" | "live", label: string, value: string][] = [];
  if (issuers.size) chips.push(["iss", "Issuer", [...issuers].join(", ")]);
  if (direction) chips.push(["dir", "Gap", direction === "up" ? "▲ token above real" : "▼ token below real"]);
  if (minGap) chips.push(["min", "Gap", `at least ${minGap}%`]);
  if (tradableOnly) chips.push(["live", "State", "tradable now"]);

  function removeChip(key: "iss" | "dir" | "min" | "live") {
    if (key === "iss") setIssuers(new Set());
    else if (key === "dir") setDirection(null);
    else if (key === "min") setMinGap(0);
    else setTradableOnly(false);
    afterFilter();
  }

  const tableClass = ["table", prefs.compact && "compact", ...(Object.entries(prefs.cols) as [ColumnKey, boolean][]).filter(([, on]) => !on).map(([key]) => `no-${key}`)]
    .filter(Boolean)
    .join(" ");
  const indexOf = new Map(order.map((company, index) => [company.rwaId, index]));

  return (
    <>
      <div className="bar" ref={bar}>
        <div
          className="seg"
          ref={seg}
          role="group"
          aria-label="Asset class"
          onScroll={(event) => {
            const el = event.currentTarget;
            el.classList.toggle("end", el.scrollLeft + el.clientWidth >= el.scrollWidth - 2);
          }}
        >
          <span className="ind" ref={ind} aria-hidden />
          {CLASS_TABS.map(([key, label]) => (
            <button
              key={key}
              type="button"
              aria-pressed={tab === key}
              onClick={() => {
                setTab(key);
                afterFilter();
              }}
            >
              {label}
              <em>{counts[key]}</em>
            </button>
          ))}
        </div>
        <div className="tools">
          <label className="find">
            <svg viewBox="0 0 16 16" aria-hidden>
              <circle cx="7" cy="7" r="4.6" />
              <path d="M10.5 10.5 14 14" />
            </svg>
            <span className="sr">Filter companies</span>
            <input
              ref={input}
              type="text"
              enterKeyHint="search"
              value={query}
              placeholder="Filter companies"
              autoComplete="off"
              spellCheck={false}
              maxLength={64}
              onChange={(event) => {
                setQuery(event.target.value);
                afterFilter();
              }}
            />
            <kbd aria-hidden>/</kbd>
          </label>
          <Popover label="Filter" icon={<FilterIcon />} badge={chips.length} open={pop === "filter"} onOpenChange={(open) => setPop(open ? "filter" : null)}>
            <FilterPanel
              issuers={issuerList}
              selected={issuers}
              direction={direction}
              minGap={minGap}
              tradableOnly={tradableOnly}
              onIssuer={(name) => {
                const next = new Set(issuers);
                if (next.has(name)) next.delete(name);
                else next.add(name);
                setIssuers(next);
                afterFilter();
              }}
              onDirection={(value) => {
                setDirection(value);
                afterFilter();
              }}
              onMinGap={(value) => {
                setMinGap(value);
                afterFilter();
              }}
              onTradableOnly={() => {
                setTradableOnly(!tradableOnly);
                afterFilter();
              }}
            />
          </Popover>
          <Popover label="Display" icon={<DisplayIcon />} open={pop === "display"} onOpenChange={(open) => setPop(open ? "display" : null)}>
            <DisplayPanel prefs={prefs} onChange={setDisplay} />
          </Popover>
        </div>
      </div>

      <div className={`chips${chips.length ? " on" : ""}`}>
        {chips.map(([key, label, value]) => (
          <span key={key} className="chip">
            <span>{label}</span>
            <b>{value}</b>
            <button type="button" aria-label={`Remove ${label.toLowerCase()} filter`} onClick={() => removeChip(key)}>
              <svg viewBox="0 0 16 16" aria-hidden>
                <path d="m4.5 4.5 7 7M11.5 4.5l-7 7" />
              </svg>
            </button>
          </span>
        ))}
        {chips.length > 0 && (
          <button
            type="button"
            className="clr"
            onClick={() => {
              setIssuers(new Set());
              setDirection(null);
              setMinGap(0);
              setTradableOnly(false);
              afterFilter();
            }}
          >
            Clear
          </button>
        )}
      </div>

      <div className={tableClass} id="table" ref={table} style={{ "--cols": columnTemplate(prefs.cols, narrow) } as CSSProperties}>
        <div className="th" aria-hidden>
          <span />
          <span>Company</span>
          <span className="r" data-c="real">
            Real share
          </span>
          <span className="r" data-c="tok">
            Token
          </span>
          <span className="r">Gap</span>
          <span data-c="tok24">Token · 24h</span>
          <span data-c="spark">Gap · 72h</span>
          <span className="r hide-m" data-c="iss">
            Issuers
          </span>
          <span className="r hide-m" data-c="liq">
            Liquidity
          </span>
          <span />
        </div>
        <div aria-live="polite" className="sr">
          {visible.length} {visible.length === 1 ? "company" : "companies"}
        </div>
        {order.length === 0 ? (
          <div className="empty">
            <b>No companies match.</b>
            <span>{tab === "watchlist" ? "Star a company with S or the star to keep it here." : "Try another filter, or include thin markets."}</span>
          </div>
        ) : (
          parts.map((part) => (
            <div key={part.key || "all"}>
              {prefs.grouping !== "none" && (
                <div className="gh">
                  <b>{part.key}</b>
                  <em>{part.companies.length}</em>
                </div>
              )}
              {part.companies.map((company) => (
                  <CompanyRow
                    key={company.rwaId}
                    company={liveCompany(company, live)}
                    index={indexOf.get(company.rwaId) ?? 0}
                    now={now}
                    points={points.get(company.group.best.mint) ?? points.get(company.group.lead.mint)}
                    tok24={tokenSeries?.[company.group.best.mint] ?? tokenSeries?.[company.group.lead.mint]}
                    starred={watchlist.items.has(company.rwaId)}
                    popStar={popStar === company.rwaId}
                    expanded={expanded.has(company.rwaId)}
                    selected={selId === company.rwaId}
                    onOpen={() => openQuick(company)}
                    onStar={() => star(company)}
                    onExpand={() => toggleExpanded(company.rwaId)}
                    onMenu={(event) => {
                      event.preventDefault();
                      setTipId(null);
                      setSelId(company.rwaId);
                      openMenu(company.rwaId, event.clientX, event.clientY);
                    }}
                    onHover={(event) => onHover(event, company)}
                    onLeave={() => setTipId(null)}
                  />
              ))}
            </div>
          ))
        )}
        <div className="more">
          {visible.length > order.length ? (
            <>
              Showing {order.length} of {visible.length} companies ·{" "}
              <button type="button" className="lnk" onClick={() => setShowAll(true)}>
                Show all
              </button>
            </>
          ) : (
            `${visible.length} ${visible.length === 1 ? "company" : "companies"}${prefs.thin || tab === "watchlist" ? "" : " · thin markets under $25K hidden, turn on in Display"}`
          )}
        </div>
      </div>

      <div className={`tip${tipCompany ? " on" : ""}`} ref={tip} aria-hidden>
        {tipCompany && (
          <>
            <b>{tipCompany.name}</b>
            <span>
              {tipCompany.group.tokens.length} token{tipCompany.group.tokens.length === 1 ? "" : "s"} · {tipCompany.issuers.length} issuer
              {tipCompany.issuers.length === 1 ? "" : "s"}
            </span>
            <span>
              {tipCompany.gap === null
                ? tipCompany.noGapLabel
                : `${tipCompany.tradable ? "Tradable now" : verdictView(tipCompany.group.best).label}: ${Math.round(tipCompany.gap * 100)} bps`}
            </span>
            <small>Click for quick view</small>
          </>
        )}
      </div>

      <RowMenu
        company={menuCompany}
        x={menu?.x ?? 0}
        y={menu?.y ?? 0}
        starred={menuCompany !== null && watchlist.items.has(menuCompany.rwaId)}
        expanded={menuCompany !== null && expanded.has(menuCompany.rwaId)}
        onClose={() => setMenu(null)}
        onQuick={() => menuCompany && openQuick(menuCompany)}
        onExpand={() => menuCompany && toggleExpanded(menuCompany.rwaId)}
        onStar={() => menuCompany && star(menuCompany)}
      />

      <QuickView
        company={quick}
        now={now}
        starred={quick !== null && watchlist.items.has(quick.rwaId)}
        onStar={() => quick && star(quick)}
        onClose={() => setQuickId(null)}
      />
    </>
  );
}
