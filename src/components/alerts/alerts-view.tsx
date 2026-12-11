"use client";

import { useSearchParams } from "next/navigation";
import { type FormEvent, useEffect, useId, useMemo, useRef, useState } from "react";
import { z } from "zod";
import { compactUsd, pct, isUp } from "@/components/app/fmt";
import { IssuerLogo, Logo } from "@/components/app/logo";
import { usePageShortcuts } from "@/components/app/page-keys";
import { Roll } from "@/components/app/roll";
import { MAX_ACTIVE_ALERTS_PER_CHAT, MAX_MIN_SIZE_USD, MAX_THRESHOLD_PCT, MIN_THRESHOLD_PCT } from "@/lib/alerts/model";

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

type Direction = "discount" | "premium";
type State =
  | { status: "idle" }
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "ready"; link: string; expiresAt: number; description: string };

const responseSchema = z.object({ link: z.url().startsWith("https://t.me/"), expiresAt: z.number(), description: z.string() });
const errorSchema = z.object({ error: z.string() });

const MIN_BPS = Math.round(MIN_THRESHOLD_PCT * 100);
const MAX_BPS = Math.round(MAX_THRESHOLD_PCT * 100);
const LIQUID = 25_000;
const MAX_MATCHES = 8;
const BPS_CHIPS = [25, 50, 100, 200];
const SIZE_CHIPS = [0, 1000, 5000, 20000];

async function createAlert(body: { mint: string; direction: Direction; thresholdPct: number; minSizeUsd: number }): Promise<State> {
  let response: Response;
  try {
    response = await fetch("/api/alerts", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  } catch {
    return { status: "error", message: "Could not reach Parallax. Check your connection and try again." };
  }
  const json: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    const parsed = errorSchema.safeParse(json);
    return { status: "error", message: parsed.success ? parsed.data.error : "Could not create the alert. Try again in a minute." };
  }
  const parsed = responseSchema.safeParse(json);
  return parsed.success ? { status: "ready", ...parsed.data } : { status: "error", message: "Unexpected response. Try again in a minute." };
}

function matches(companies: AlertCompany[], query: string): AlertCompany[] {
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

const logoSrc = (c: AlertCompany) => c.image ?? (c.tokens[0] ? `/api/logo/${encodeURIComponent(c.tokens[0].mint)}` : null);

function Gap({ gap, tradable, className }: { gap: number; tradable: boolean; className?: string }) {
  const up = isUp(gap);
  return (
    <span className={`gp ${up ? "up" : "down"}${tradable ? "" : " drift"}${className ? ` ${className}` : ""}`}>
      <span aria-hidden>{up ? "▲" : "▼"}</span> <Roll value={pct(gap)} />
      <span className="sr">{tradable ? ", tradable" : ", drift while the market is closed"}</span>
    </span>
  );
}

function Picker({ companies, onPick, error, errorId, inputRef }: { companies: AlertCompany[]; onPick(c: AlertCompany): void; error: string; errorId: string; inputRef: React.RefObject<HTMLInputElement | null> }) {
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
        id="alert-company"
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
            if (list[at]) onPick(list[at]);
          } else if (e.key === "Escape" && open) {
            e.stopPropagation();
            setOpen(false);
          }
        }}
      />
      <kbd aria-hidden>/</kbd>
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

function Quick({ values, current, label, format, onPick }: { values: number[]; current: string; label: string; format(v: number): React.ReactNode; onPick(v: number): void }) {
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

export function AlertsView({ companies }: { companies: AlertCompany[] }) {
  const params = useSearchParams();
  const initial = useMemo(() => {
    const mint = params.get("mint");
    const company = mint ? companies.find((c) => c.tokens.some((t) => t.mint === mint)) : undefined;
    return company && mint ? { company, mint } : null;
  }, [companies, params]);
  const [company, setCompany] = useState<AlertCompany | null>(initial?.company ?? null);
  const [mint, setMint] = useState<string | null>(initial?.mint ?? null);
  const [direction, setDirection] = useState<Direction>(params.get("side") === "premium" ? "premium" : "discount");
  const [bps, setBps] = useState("100");
  const [size, setSize] = useState("0");
  const [touched, setTouched] = useState(false);
  const [companyError, setCompanyError] = useState("");
  const [state, setState] = useState<State>({ status: "idle" });
  const search = useRef<HTMLInputElement>(null);
  const bpsInput = useRef<HTMLInputElement>(null);
  const sizeInput = useRef<HTMLInputElement>(null);
  const tokensRef = useRef<HTMLDivElement>(null);
  const ids = { company: useId(), bps: useId(), bpsHelp: useId(), bpsErr: useId(), size: useId(), sizeHelp: useId(), sizeErr: useId() };

  usePageShortcuts([["/", "Search a company"]]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (event.key !== "/" || target?.closest?.("input, textarea, select, [role=dialog]") || event.metaKey || event.ctrlKey || event.altKey) return;
      if (!search.current) return;
      event.preventDefault();
      search.current.focus();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const bpsValue = bps.trim() === "" ? NaN : Number(bps);
  const sizeValue = size.trim() === "" ? 0 : Number(size);
  const bpsProblem = Number.isInteger(bpsValue) && bpsValue >= MIN_BPS && bpsValue <= MAX_BPS ? "" : `Whole basis points from ${MIN_BPS} to ${MAX_BPS}.`;
  const sizeProblem = Number.isFinite(sizeValue) && sizeValue >= 0 && sizeValue <= MAX_MIN_SIZE_USD ? "" : `From $0 to ${compactUsd(MAX_MIN_SIZE_USD)}.`;
  const token = company?.tokens.find((t) => t.mint === mint) ?? null;

  const pick = (c: AlertCompany) => {
    setCompany(c);
    setMint(c.tokens[0]?.mint ?? null);
    setCompanyError("");
    setState({ status: "idle" });
    requestAnimationFrame(() => tokensRef.current?.querySelector<HTMLInputElement>("input:checked")?.focus());
  };

  async function submit(event: FormEvent) {
    event.preventDefault();
    setTouched(true);
    if (!company || !token) {
      setCompanyError("Pick a company first.");
      search.current?.focus();
      return;
    }
    if (bpsProblem) return bpsInput.current?.focus();
    if (sizeProblem) return sizeInput.current?.focus();
    setState({ status: "loading" });
    setState(await createAlert({ mint: token.mint, direction, thresholdPct: bpsValue / 100, minSizeUsd: sizeValue }));
  }

  const amount = Number.isFinite(bpsValue) && bpsValue > 0 ? `${(bpsValue / 100).toFixed(2)}%` : null;

  return (
    <div className="wrap">
      <form className="card" noValidate aria-labelledby="alert-form-h" onSubmit={submit}>
        <h2 id="alert-form-h">New alert</h2>

        <div className="fld">
          <label className="lbl" htmlFor="alert-company">
            Company
          </label>
          {company ? (
            <div className="picked">
              <Logo ticker={company.ticker} image={logoSrc(company)} size={32} />
              <span className="nm">
                <b>{company.name}</b>
                <em>
                  {company.ticker} · {company.tokens.length} <span className="say">token{company.tokens.length > 1 ? "s" : ""}</span>
                </em>
              </span>
              <button
                type="button"
                className="chg"
                aria-label="Change company"
                onClick={() => {
                  setCompany(null);
                  setMint(null);
                  setState({ status: "idle" });
                  requestAnimationFrame(() => search.current?.focus());
                }}
              >
                Change
              </button>
            </div>
          ) : (
            <Picker companies={companies} onPick={pick} error={companyError} errorId={ids.company} inputRef={search} />
          )}
          <span className="err" id={ids.company}>
            {companyError}
          </span>
        </div>

        {company && (
          <fieldset className="fld">
            <legend>Token</legend>
            <div className="toks" ref={tokensRef}>
              {company.tokens.map((t, i) => (
                <label key={t.mint} className="tok" style={{ "--i": i } as React.CSSProperties}>
                  <input
                    className="vh"
                    type="radio"
                    name="token"
                    value={t.mint}
                    checked={t.mint === mint}
                    onChange={() => {
                      setMint(t.mint);
                      setState({ status: "idle" });
                    }}
                  />
                  <IssuerLogo name={t.issuer} size={24} />
                  <span className="nm">
                    <b>{t.symbol}</b>
                    <em>{t.issuer}</em>
                  </span>
                  {t.gapPct == null ? <span className="na">No reference</span> : <Gap gap={t.gapPct} tradable={t.tradable} />}
                </label>
              ))}
            </div>
          </fieldset>
        )}

        <fieldset className="fld">
          <legend>Direction</legend>
          <div className={`seg2${direction === "premium" ? " r" : ""}`}>
            <span className="ind" aria-hidden />
            {(
              [
                ["discount", "▼", "down", "Below real price"],
                ["premium", "▲", "up", "Above real price"],
              ] as const
            ).map(([value, arrow, tone, label]) => (
              <label key={value}>
                <input className="vh" type="radio" name="direction" value={value} checked={direction === value} onChange={() => setDirection(value)} />
                <span className={tone} aria-hidden>
                  {arrow}
                </span>
                {label}
              </label>
            ))}
          </div>
        </fieldset>

        <div className="grid2">
          <div className="fld">
            <label className="lbl" htmlFor={ids.bps}>
              Gap at least
            </label>
            <div className="unit">
              <input
                ref={bpsInput}
                className="inp mono"
                id={ids.bps}
                name="threshold"
                type="number"
                inputMode="numeric"
                min={MIN_BPS}
                max={MAX_BPS}
                step={5}
                value={bps}
                aria-describedby={`${ids.bpsHelp} ${ids.bpsErr}`}
                aria-invalid={touched && bpsProblem ? true : undefined}
                onChange={(e) => setBps(e.target.value)}
                onBlur={() => setTouched(true)}
              />
              <em>bps</em>
            </div>
            <Quick
              values={BPS_CHIPS}
              current={bps}
              label="Quick gap"
              onPick={(v) => setBps(String(v))}
              format={(v) => (
                <>
                  {v} <span className="say">bps</span>
                </>
              )}
            />
            <span className="help" id={ids.bpsHelp} aria-live="polite">
              {Number.isFinite(bpsValue) && (
                <>
                  = <Roll value={`${(bpsValue / 100).toFixed(2)}%`} /> from the real price
                </>
              )}
            </span>
            <span className="err" id={ids.bpsErr}>
              {touched ? bpsProblem : ""}
            </span>
          </div>
          <div className="fld">
            <label className="lbl" htmlFor={ids.size}>
              Fillable size
            </label>
            <div className="unit pre">
              <input
                ref={sizeInput}
                className="inp mono"
                id={ids.size}
                name="minSize"
                type="number"
                inputMode="numeric"
                min={0}
                max={MAX_MIN_SIZE_USD}
                step={500}
                value={size}
                aria-describedby={`${ids.sizeHelp} ${ids.sizeErr}`}
                aria-invalid={touched && sizeProblem ? true : undefined}
                onChange={(e) => setSize(e.target.value)}
                onBlur={() => setTouched(true)}
              />
              <em>$</em>
            </div>
            <Quick
              values={SIZE_CHIPS}
              current={size.trim() === "" ? "0" : size}
              label="Quick size"
              onPick={(v) => setSize(String(v))}
              format={(v) => (v ? compactUsd(v) : <span className="say">Any</span>)}
            />
            <span className="help" id={ids.sizeHelp}>
              {sizeValue > 0 ? "Needs a positive net edge at this size" : "Any size: alerts on the gap alone"}
            </span>
            <span className="err" id={ids.sizeErr}>
              {touched ? sizeProblem : ""}
            </span>
          </div>
        </div>

        <fieldset className="fld">
          <legend>Delivery</legend>
          <label className="opt">
            <input className="vh" type="radio" name="delivery" value="telegram" defaultChecked />
            <span className="tg" aria-hidden>
              <svg viewBox="0 0 16 16">
                <path d="M14 2.5 1.8 7.3l4 1.4L12 4.5 7.4 9.6v3.6l2.2-2.4 2.8 2.1z" />
              </svg>
            </span>
            <span className="tx">
              <b>Telegram</b>
              <span>No wallet or account needed</span>
            </span>
            <span className="ck" aria-hidden>
              <svg viewBox="0 0 16 16">
                <path d="m3.5 8.5 3 3 6-7" />
              </svg>
            </span>
          </label>
        </fieldset>

        <div className="rule" aria-live="polite">
          {company && token ? (
            <>
              Tell me when <span className="tokc mono">{token.symbol}</span> by <b>{token.issuer}</b> trades at least{" "}
              {amount ? (
                <b className="mono">
                  <Roll value={amount} />
                </b>
              ) : (
                <b>a threshold</b>
              )}{" "}
              {direction === "discount" ? <b className="down">▼ below</b> : <b className="up">▲ above</b>} the real {company.ticker} price while NYSE is open
              {sizeValue > 0 && Number.isFinite(sizeValue) && (
                <>
                  , and{" "}
                  <b className="mono">
                    <Roll value={compactUsd(sizeValue)} />
                  </b>{" "}
                  is fillable with a positive net edge
                </>
              )}
              .
              <div className="now">
                <span>Now</span>
                {token.gapPct == null ? (
                  <span className="na">No reference price</span>
                ) : (
                  <>
                    <Gap gap={token.gapPct} tradable={token.tradable} />
                    <span>{token.tradable ? "tradable gap" : "drift, not tradable"}</span>
                  </>
                )}
              </div>
            </>
          ) : (
            "Pick a company to preview the rule."
          )}
        </div>

        {state.status === "error" && (
          <p className="ferr" role="alert">
            {state.message}
          </p>
        )}

        <div className="sub">
          <button className="btn pri" type="submit" disabled={state.status === "loading"} aria-busy={state.status === "loading"}>
            <svg viewBox="0 0 16 16" aria-hidden>
              <path d="M4 11V7a4 4 0 0 1 8 0v4l1 1.5H3z" />
              <path d="M6.5 14h3" />
            </svg>
            {state.status === "loading" ? "Creating" : "Create alert"}
          </button>
        </div>
      </form>

      <div className="side-col">
        {state.status === "ready" && (
          <section className="card done" aria-labelledby="alert-done-h" aria-live="polite">
            <h2 id="alert-done-h">One more step</h2>
            <p>{state.description}.</p>
            <a className="btn pri" href={state.link} target="_blank" rel="noopener noreferrer">
              <svg viewBox="0 0 16 16" aria-hidden>
                <path d="M14 2.5 1.8 7.3l4 1.4L12 4.5 7.4 9.6v3.6l2.2-2.4 2.8 2.1z" />
              </svg>
              Turn on in Telegram
            </a>
            <p className="fine">
              Opens the Parallax bot. Tap Start and the alert is on. The link works once and expires at{" "}
              {new Date(state.expiresAt).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" })}.
            </p>
          </section>
        )}
        <section className="card mine" aria-labelledby="alert-mine-h">
          <h2 id="alert-mine-h">Your alerts</h2>
          <p>They live in your Telegram chat.</p>
          <div className="cmds">
            <div>
              <code>/alerts</code>
              <span>List active</span>
            </div>
            <div>
              <code>/stop &lt;id&gt;</code>
              <span>Turn one off</span>
            </div>
            <div>
              <span>Limit</span>
              <span>
                <span className="mono">{MAX_ACTIVE_ALERTS_PER_CHAT}</span> per chat
              </span>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}
