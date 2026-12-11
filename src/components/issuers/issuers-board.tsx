"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { type CSSProperties, type MouseEvent, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { compactUsd, pct, isUp } from "@/components/app/fmt";
import { IssuerLogo, Logo } from "@/components/app/logo";
import { usePageShortcuts } from "@/components/app/page-keys";
import { Roll } from "@/components/app/roll";
import { MIN_TRACKING_LIQUIDITY_USD, MIN_TRACKING_SAMPLES, type IssuerScore, type ScoredToken } from "@/lib/issuers/model";
import { SortMenu } from "./sort-menu";

type View = "all" | "ranked" | "unranked";
type Sort = "score" | "gap" | "liq" | "h2h";

const TOKENS_SHOWN = 15;
const SORTS = [
  ["score", "Score"],
  ["gap", "Typical gap"],
  ["liq", "Liquidity"],
  ["h2h", "Head to head"],
] as const;
const COMPARE: Record<Sort, (a: IssuerScore, b: IssuerScore) => number> = {
  score: (a, b) => (b.score ?? 0) - (a.score ?? 0),
  gap: (a, b) => (a.medianAbsGapPct ?? Infinity) - (b.medianAbsGapPct ?? Infinity),
  liq: (a, b) => b.liquidityUsd - a.liquidityUsd,
  h2h: (a, b) => b.headToHead.wins / (b.headToHead.contests || 1) - a.headToHead.wins / (a.headToHead.contests || 1),
};

const tipEl = () => document.querySelector<HTMLElement>("[data-issuer-tip]");
const count = (v: number) => v.toLocaleString("en-US");
const day = (ms: number) => new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", month: "short", day: "numeric" }).format(ms);

function Dash({ label }: { label: string }) {
  return (
    <span className="na" title={label}>
      <span aria-hidden>–</span>
      <span className="vh">{label}</span>
    </span>
  );
}

function AbsGap({ value }: { value: number | null }) {
  return value == null ? <Dash label="No data" /> : <Roll value={`${value.toFixed(2)}%`} />;
}

function Bias({ value }: { value: number | null }) {
  if (value == null) return <Dash label="No data" />;
  if (Math.abs(value) < 0.005)
    return (
      <span className="gp flat sm" title="No bias">
        <Roll value="0.00%" />
      </span>
    );
  const up = isUp(value);
  return (
    <span className={`gp sm ${up ? "up" : "down"}`} title={`${Math.abs(value).toFixed(2)}% ${up ? "above" : "below"} real`}>
      <span aria-hidden>{up ? "▲" : "▼"}</span> <Roll value={pct(value)} />
    </span>
  );
}

function Meter({ score, index, small }: { score: number; index: number; small?: boolean }) {
  return (
    <span className={`meter${small ? " sm" : ""}`} role="meter" aria-label="Tracking score" aria-valuemin={0} aria-valuemax={100} aria-valuenow={score}>
      <b>
        <Roll value={String(score)} />
      </b>
      <span className="trk">
        <i style={{ "--w": `${score}%`, "--i": index } as CSSProperties} />
      </span>
    </span>
  );
}

function HeadToHead({ wins, contests }: { wins: number; contests: number }) {
  if (!contests) return <Dash label="No shared stocks" />;
  return (
    <span className="two">
      <span className="mono">
        <Roll value={`${wins}/${contests}`} />
      </span>
      {contests <= 12 && (
        <span className="h2h" aria-hidden>
          {Array.from({ length: contests }, (_, k) => (
            <i key={k} className={k < wins ? "w" : undefined} />
          ))}
        </span>
      )}
    </span>
  );
}

function tokenStatus(token: ScoredToken): string {
  if (token.eligibility === "few_samples") return `Under ${MIN_TRACKING_SAMPLES} samples`;
  if (token.eligibility === "thin") return "Thin liquidity";
  return "Ranked";
}

function Tokens({ issuer, days, images, full, onFull }: { issuer: IssuerScore; days: number; images: Record<string, string | null>; full: boolean; onFull(): void }) {
  if (!issuer.tokens.length) {
    return (
      <div className="notk">
        No open-market samples in {days} days · {issuer.tokenCount} listed on CoinGecko
      </div>
    );
  }
  const list = [...issuer.tokens].sort((a, b) => (b.medianLiquidityUsd ?? 0) - (a.medianLiquidityUsd ?? 0));
  const shown = full ? list : list.slice(0, TOKENS_SHOWN);
  return (
    <>
      <div className="tkh" aria-hidden>
        <span>Token</span>
        <span className="r">Typical</span>
        <span className="r c-p90">90th pct</span>
        <span className="r c-bias">Bias</span>
        <span className="r c-liq">Liquidity</span>
        <span className="r c-smp">Samples</span>
        <span>Score</span>
      </div>
      {shown.map((token, k) => (
        <div key={token.mint} className={`tkr${token.eligibility !== "ranked" ? " mute" : ""}`}>
          <Link className="co tl" href={`/asset/${encodeURIComponent(token.rwaId)}`}>
            <Logo ticker={token.ticker} image={images[token.rwaId]} size={24} />
            <span className="nm">
              <b>
                {token.ticker} <span>{token.assetName}</span>
              </b>
              <em>{token.symbol}</em>
            </span>
          </Link>
          <span className="r mono">
            <AbsGap value={token.medianAbsGapPct} />
          </span>
          <span className="r mono c-p90">
            <AbsGap value={token.p90AbsGapPct} />
          </span>
          <span className="r c-bias">
            <Bias value={token.meanGapPct} />
          </span>
          <span className="r mono c-liq">{token.medianLiquidityUsd == null ? <Dash label="No data" /> : <Roll value={compactUsd(token.medianLiquidityUsd)} />}</span>
          <span className="r mono c-smp">
            <Roll value={count(token.samples)} />
          </span>
          <span>{token.score != null ? <Meter score={token.score} index={Math.min(k, 12)} small /> : <span className="st">{tokenStatus(token)}</span>}</span>
        </div>
      ))}
      <div className="tkf">
        <span>
          {shown.length < list.length ? `${shown.length} of ${list.length} tracked` : `${list.length} tracked`} · {issuer.tokenCount} listed on CoinGecko
        </span>
        {list.length > TOKENS_SHOWN && (
          <button type="button" onClick={onFull}>
            {full ? "Show fewer" : `Show all ${list.length}`}
          </button>
        )}
      </div>
    </>
  );
}

interface Line {
  issuer: IssuerScore;
  rank: number | null;
}

export interface IssuersBoardProps {
  issuers: IssuerScore[];
  from: number;
  to: number;
  samples: number;
  images: Record<string, string | null>;
}

export function IssuersBoard({ issuers, from, to, samples, images }: IssuersBoardProps) {
  const ranked = useMemo(() => issuers.filter((i) => i.score != null), [issuers]);
  const unranked = useMemo(() => issuers.filter((i) => i.score == null), [issuers]);
  const [view, setView] = useState<View>("all");
  const [sort, setSort] = useState<Sort>("score");
  const [expanded, setExpanded] = useState<ReadonlyMap<string, number>>(new Map());
  const [full, setFull] = useState<ReadonlySet<string>>(new Set());
  const [sel, setSel] = useState(-1);
  const rows = useRef<HTMLDivElement>(null);
  const days = Math.round((to - from) / 864e5);

  usePageShortcuts([
    ["J", "Next issuer"],
    ["K", "Previous issuer"],
    ["X", "Show tokens"],
    ["↵", "Show tokens"],
  ]);

  const lines = useMemo<Line[]>(() => {
    const rankOf = new Map([...ranked].sort(COMPARE.score).map((issuer, k) => [issuer.issuerName, k + 1]));
    const out: Line[] = [];
    if (view !== "unranked") for (const issuer of [...ranked].sort(COMPARE[sort])) out.push({ issuer, rank: rankOf.get(issuer.issuerName) ?? null });
    if (view !== "ranked") for (const issuer of unranked) out.push({ issuer, rank: null });
    return out;
  }, [ranked, unranked, view, sort]);

  const hideTip = useCallback(() => tipEl()?.classList.remove("on"), []);

  const toggle = useCallback(
    (name: string) => {
      setExpanded((prev) => {
        const next = new Map(prev);
        if ((prev.get(name) ?? 0) > 0) next.set(name, -Math.abs(prev.get(name)!));
        else next.set(name, Math.abs(prev.get(name) ?? 0) + 1);
        return next;
      });
      hideTip();
    },
    [hideTip],
  );

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (target?.closest?.("input, textarea, select, [role=dialog], [role=listbox]") || event.metaKey || event.ctrlKey || event.altKey) return;
      const move = (d: number) => {
        if (!lines.length) return;
        const next = Math.max(0, Math.min(lines.length - 1, sel + d));
        setSel(next);
        rows.current?.querySelectorAll(".grp")[next]?.scrollIntoView({ block: "nearest", behavior: "smooth" });
      };
      if (event.key === "j") move(1);
      else if (event.key === "k") move(-1);
      else if ((event.key === "x" || (event.key === "Enter" && !target?.closest?.("button, a"))) && lines[sel]) {
        event.preventDefault();
        toggle(lines[sel].issuer.issuerName);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [lines, sel, toggle]);

  const showTip = (event: MouseEvent, issuer: IssuerScore) => {
    const el = tipEl();
    if (!el) return;
    if ((event.target as HTMLElement).closest("button, .tks")) return hideTip();
    const top = issuer.tokens[0];
    const parts: string[] =
      issuer.score == null
        ? [`${issuer.tokenCount} listed · ${issuer.trackedCount} tracked · none scored`, ...(top ? [`Most liquid ${top.symbol}: ${tokenStatus(top).toLowerCase()}`] : [])]
        : [
            `Average of ${issuer.rankedCount} token scores`,
            ...(issuer.headToHead.contests ? [`Best on ${issuer.headToHead.wins} of ${issuer.headToHead.contests} shared stocks`] : []),
          ];
    el.replaceChildren();
    const title = document.createElement("b");
    title.textContent = issuer.score == null ? issuer.issuerName : `${issuer.issuerName} · ${issuer.score}`;
    el.append(title);
    for (const text of parts) {
      const span = document.createElement("span");
      span.textContent = text;
      el.append(span);
    }
    const hint = document.createElement("small");
    hint.textContent = "Click for tokens";
    el.append(hint);
    el.style.transform = `translate(${Math.min(event.clientX + 16, window.innerWidth - 250)}px, ${event.clientY + 18}px)`;
    el.classList.add("on");
  };

  const best = ranked[0];
  const tight = [...ranked].sort(COMPARE.gap)[0];

  return (
    <>
      {best && tight && (
        <section className="kpis" aria-label="Summary">
          <div className="kpi">
            <small>Top tracker · {best.issuerName}</small>
            <b>
              <Roll value={String(best.score)} />
            </b>
            <span>out of 100</span>
          </div>
          <div className="kpi">
            <small>Tightest gap · {tight.issuerName}</small>
            <b>
              <Roll value={tight.medianAbsGapPct == null ? "–" : `${tight.medianAbsGapPct.toFixed(2)}%`} />
            </b>
            <span>median, market open</span>
          </div>
          <div className="kpi">
            <small>Issuers ranked</small>
            <b>
              <Roll value={`${ranked.length}/${issuers.length}`} />
            </b>
            <span>{unranked.length} not ranked yet</span>
          </div>
          <div className="kpi">
            <small>Open-market samples</small>
            <b>
              <Roll value={count(samples)} />
            </b>
            <span>
              {day(from)} to {day(to)}
            </span>
          </div>
        </section>
      )}

      <div className="bar">
        <Segmented
          value={view}
          options={[
            ["all", "All", issuers.length],
            ["ranked", "Ranked", ranked.length],
            ["unranked", "Not ranked", unranked.length],
          ]}
          onChange={(v) => {
            setView(v);
            setSel(-1);
          }}
        />
        <div className="tools">
          <SortMenu<Sort> label="Sort" options={SORTS} value={sort} onChange={setSort} />
        </div>
      </div>

      <div className="table" role="region" aria-label="Issuer league table">
        <div className="ith it" aria-hidden>
          <span>#</span>
          <span>Issuer</span>
          <span>Score</span>
          <span className="r c-gap">Typical</span>
          <span className="r c-p90">90th pct</span>
          <span className="r c-bias">Bias</span>
          <span className="r c-rt">Round trip</span>
          <span className="r c-liq">Liquidity</span>
          <span className="r c-cov">Ranked</span>
          <span className="r c-h2h">Head to head</span>
          <span />
        </div>
        <div ref={rows}>
          {!ranked.length && view !== "unranked" ? (
            <div className="empty">
              <b>No issuer scored yet</b>
              <span>Scores appear after a trading session.</span>
            </div>
          ) : (
            lines.map(({ issuer, rank }, k) => {
              const unr = rank == null;
              const state = expanded.get(issuer.issuerName) ?? 0;
              const open = state > 0;
              const id = `tk-${k}`;
              return (
                <IssuerGroup key={issuer.issuerName} first={unr && (k === 0 || lines[k - 1].rank != null)}>
                  <div
                    className={`grp${open ? " ex" : ""}${unr ? " unr" : ""}${k === sel ? " sel" : ""}`}
                    style={{ "--i": Math.min(k, 14) } as CSSProperties}
                  >
                    <div
                      className="it irow"
                      onClick={() => {
                        setSel(k);
                        toggle(issuer.issuerName);
                      }}
                      onMouseMove={(e) => showTip(e, issuer)}
                      onMouseLeave={hideTip}
                    >
                      <span className="rk">{rank ?? ""}</span>
                      <span className="in">
                        <IssuerLogo name={issuer.issuerName} size={30} />
                        <span className="nm">
                          <b>{issuer.issuerName}</b>
                          <em>
                            {issuer.samples ? (
                              <>
                                <Roll value={count(issuer.samples)} /> <span className="say">samples</span>
                              </>
                            ) : (
                              <span className="say">No samples</span>
                            )}
                          </em>
                        </span>
                      </span>
                      <span>{issuer.score == null ? <Dash label="Not ranked" /> : <Meter score={issuer.score} index={k} />}</span>
                      <span className="r mono c-gap">
                        <AbsGap value={issuer.medianAbsGapPct} />
                      </span>
                      <span className="r mono c-p90">
                        <AbsGap value={issuer.p90AbsGapPct} />
                      </span>
                      <span className="r c-bias">
                        <Bias value={issuer.biasPct} />
                      </span>
                      <span className="r c-rt">
                        {issuer.roundTripCostPct == null ? (
                          <Dash label="No recent quote" />
                        ) : (
                          <span className="two">
                            <span className="mono">
                              <Roll value={`${issuer.roundTripCostPct.toFixed(2)}%`} />
                            </span>
                            <small>{issuer.costCoverage} quoted</small>
                          </span>
                        )}
                      </span>
                      <span className="r mono c-liq">{unr ? <Dash label="No data" /> : <Roll value={compactUsd(issuer.liquidityUsd)} />}</span>
                      <span className="r c-cov">
                        <span className="cov">
                          <span className="mono">
                            <Roll value={`${issuer.rankedCount}/${issuer.trackedCount}`} />
                          </span>
                          <span className="trk" aria-hidden>
                            <i style={{ "--w": `${issuer.trackedCount ? (issuer.rankedCount / issuer.trackedCount) * 100 : 0}%` } as CSSProperties} />
                          </span>
                        </span>
                      </span>
                      <span className="r c-h2h">
                        <HeadToHead {...issuer.headToHead} />
                      </span>
                      <button
                        type="button"
                        className="chev"
                        aria-label={`${issuer.issuerName} tokens`}
                        aria-expanded={open}
                        aria-controls={id}
                        onClick={(e) => {
                          e.stopPropagation();
                          toggle(issuer.issuerName);
                        }}
                      >
                        <svg viewBox="0 0 16 16" aria-hidden>
                          <path d="m4.5 6.5 3.5 3.5 3.5-3.5" />
                        </svg>
                      </button>
                    </div>
                    <div className="tks" id={id}>
                      <div className="tks-in" key={Math.abs(state)}>
                        {state !== 0 && (
                          <Tokens
                            issuer={issuer}
                            days={days}
                            images={images}
                            full={full.has(issuer.issuerName)}
                            onFull={() =>
                              setFull((prev) => {
                                const next = new Set(prev);
                                if (!next.delete(issuer.issuerName)) next.add(issuer.issuerName);
                                return next;
                              })
                            }
                          />
                        )}
                      </div>
                    </div>
                  </div>
                </IssuerGroup>
              );
            })
          )}
        </div>
      </div>
      <div className="tip" data-issuer-tip aria-hidden />
    </>
  );
}

function IssuerGroup({ first, children }: { first: boolean; children: React.ReactNode }) {
  return (
    <>
      {first && (
        <div className="divider">
          <b>Not ranked yet</b>
          <span>
            Needs a token with {MIN_TRACKING_SAMPLES}+ samples and {compactUsd(MIN_TRACKING_LIQUIDITY_USD)} liquidity
          </span>
        </div>
      )}
      {children}
    </>
  );
}

function Segmented<T extends string>({ value, options, onChange }: { value: T; options: readonly (readonly [T, string, number])[]; onChange(value: T): void }) {
  const root = useRef<HTMLDivElement>(null);
  const ind = useRef<HTMLSpanElement>(null);

  useLayoutEffect(() => {
    const place = () => {
      const on = root.current?.querySelector<HTMLElement>('[aria-pressed="true"]');
      if (!on || !ind.current) return;
      ind.current.style.width = `${on.offsetWidth}px`;
      ind.current.style.transform = `translateX(${on.offsetLeft}px)`;
    };
    place();
    window.addEventListener("resize", place);
    return () => window.removeEventListener("resize", place);
  }, [value]);

  return (
    <div ref={root} className="seg" role="group" aria-label="Show">
      <span ref={ind} className="ind" />
      {options.map(([v, label, n]) => (
        <button key={v} type="button" aria-pressed={v === value} onClick={() => onChange(v)}>
          {label}
          <em>{n}</em>
        </button>
      ))}
    </div>
  );
}

export function IssuersRetry() {
  const router = useRouter();
  return (
    <button type="button" className="btn" onClick={() => router.refresh()}>
      Try again
    </button>
  );
}
