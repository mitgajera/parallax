"use client";

import { CONNECT_LABEL } from "@/components/wallet/privy-store";
import { useWallet } from "@solana/wallet-adapter-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { type CSSProperties, type FormEvent, type ReactNode, useEffect, useId, useRef, useState } from "react";
import { GapPill, pct, usd } from "@/components/app/fmt";
import { IssuerLogo, Logo } from "@/components/app/logo";
import { Roll } from "@/components/app/roll";
import { openWallet } from "@/components/app/stores";
import { shortMint } from "@/lib/format";
import { requestHoldings, type HoldingsData, type ImpostorView, type PositionView } from "./holdings-api";
import { markMintsFor, PnlCell, PnlSummary, useWalletPnl, YourTrades, type Tracked, type WalletPnl } from "./pnl-view";

type State = { status: "idle" } | { status: "loading"; owner: string } | { status: "error"; owner: string; message: string } | { status: "ready"; data: HoldingsData };

const BASE58 = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

const usd0 = (v: number | null) => (v == null ? "–" : `$${v.toLocaleString("en-US", { maximumFractionDigits: Math.abs(v) < 100 ? 2 : 0 })}`);
const signed = (v: number) => `${v > 0 ? "+" : v < 0 ? "−" : ""}$${Math.abs(v).toLocaleString("en-US", { maximumFractionDigits: Math.abs(v) < 100 ? 2 : 0 })}`;
const shares = (v: number) => (v < 1 ? v.toLocaleString("en-US", { maximumSignificantDigits: 3 }) : v.toLocaleString("en-US", { maximumFractionDigits: 2 }));

function addressProblem(value: string): string {
  if (!value || BASE58.test(value)) return "";
  if (/[0OIl]/.test(value)) return "Solana addresses never contain 0, O, I or l.";
  if (value.length < 32) return `Too short: ${value.length} of at least 32 characters.`;
  return "Not a Solana address.";
}

function Svg({ children }: { children: React.ReactNode }) {
  return (
    <svg viewBox="0 0 16 16" aria-hidden>
      {children}
    </svg>
  );
}


function Summary({ data, pnl }: { data: HoldingsData; pnl: WalletPnl }) {
  const { summary, impostors, positions } = data;
  const held = positions.length > 0;
  const compared = summary.comparedValueUsd > 0;
  const showPnl = pnl.totals.tracked > 0;
  const count = (held ? (compared ? 4 : 2) : 0) + (showPnl ? 1 : 0);
  if (count === 0) return null;
  const drift = positions.some((p) => p.carriedUsd != null && p.verdict !== "premium");
  const carriedPct = compared && summary.realValueUsd ? (summary.carriedUsd / summary.realValueUsd) * 100 : null;
  const up = summary.carriedUsd >= 0;
  return (
    <section className="hk" aria-label="Wallet summary" style={{ "--n": count } as CSSProperties}>
      {held && (
        <div>
          <small>Token value</small>
          <b className="tokc">
            <Roll value={usd0(summary.valueUsd)} />
          </b>
          <span>
            {summary.pricedCount} priced{summary.unpricedCount ? ` · ${summary.unpricedCount} unpriced` : ""}
            {!compared && " · no real price"}
          </span>
        </div>
      )}
      {held && compared && (
        <div>
          <small>Real value</small>
          <b>
            <Roll value={usd0(summary.realValueUsd)} />
          </b>
          <span>{summary.comparedValueUsd === summary.valueUsd ? "At the real share price" : `For the ${usd0(summary.comparedValueUsd)} with a real price`}</span>
        </div>
      )}
      {held && compared && (
        <div>
          <small>Carried · {drift ? "drift" : "tradable"}</small>
          <b className={up ? "up" : "down"}>
            <Roll value={signed(summary.carriedUsd)} />
          </b>
          <span>{carriedPct == null ? "–" : `${up ? "▲" : "▼"} ${pct(carriedPct)} vs real`}</span>
        </div>
      )}
      {held && (
        <div>
          <small>Lookalikes</small>
          <b>
            <Roll value={String(impostors.length)} />
          </b>
          {impostors.length ? (
            <span>Flagged below</span>
          ) : data.impostorCheck === "unavailable" ? (
            <span>Check unavailable</span>
          ) : data.impostorCheck === "partial" ? (
            <span>Partial check</span>
          ) : (
            <span className="ok">
              <Svg>
                <path d="m3.5 8.5 3 3 6-7" />
              </Svg>
              All mints verified
            </span>
          )}
        </div>
      )}
      {showPnl && <PnlSummary pnl={pnl} />}
    </section>
  );
}

function Lookalikes({ impostors }: { impostors: ImpostorView[] }) {
  return (
    <div className="chk bad" role="alert">
      <Svg>
        <path d="M8 2.5 14 13H2z" />
        <path d="M8 6.5v3M8 11.3v.1" />
      </Svg>
      <span className="chk-t">
        <span>
          <b>
            {impostors.length} lookalike token{impostors.length > 1 ? "s" : ""}
          </b>{" "}
          named like a real stock but not issued by its issuer. Not counted below.
        </span>
        {impostors.map((impostor) => {
          const real = impostor.lookalikeOf[0];
          return (
            <span key={impostor.mint} className="chk-i">
              <span className="mono">
                {shares(impostor.amount)} {impostor.symbol}
              </span>{" "}
              <a href={`https://solscan.io/token/${encodeURIComponent(impostor.mint)}`} target="_blank" rel="noopener noreferrer" className="mono">
                {shortMint(impostor.mint)}
              </a>
              . Real {real.tokenSymbol} by {real.issuerName}:{" "}
              <Link href={`/asset/${encodeURIComponent(real.rwaId)}`} className="mono">
                {shortMint(real.mint)}
              </Link>
            </span>
          );
        })}
      </span>
    </div>
  );
}

function Positions({ positions, tracked }: { positions: PositionView[]; tracked: Map<string, Tracked> }) {
  const router = useRouter();
  const [hover, setHover] = useState<string | null>(null);
  const [showDust, setShowDust] = useState(false);
  const sorted = [...positions].sort((a, b) => (b.valueUsd ?? 0) - (a.valueUsd ?? 0));
  const main = sorted.filter((p) => p.valueUsd == null || p.valueUsd >= 1);
  const dust = sorted.filter((p) => p.valueUsd != null && p.valueUsd < 1);
  const total = main.reduce((t, p) => t + (p.valueUsd ?? 0), 0) || 1;
  const list = showDust ? main.concat(dust) : main;

  return (
    <>
      <div className="mix" aria-hidden>
        {main
          .filter((p) => (p.valueUsd ?? 0) > 0)
          .map((p, k) => (
            <i
              key={p.mint}
              className={hover === p.mint ? "on" : undefined}
              style={{ flex: (p.valueUsd ?? 0) / total, "--k": Math.min(k, 6) } as CSSProperties}
              title={`${p.ticker} ${(((p.valueUsd ?? 0) / total) * 100).toFixed(1)}%`}
              onMouseEnter={() => setHover(p.mint)}
              onMouseLeave={() => setHover(null)}
            />
          ))}
      </div>
      <section className="ptable" aria-label="Positions">
        <div className="pr ph" aria-hidden>
          <span>Asset</span>
          <span className="r c-sh">Shares</span>
          <span className="r c-px">Token price</span>
          <span className="r">Token value</span>
          <span className="r c-real">Real value</span>
          <span className="r">Gap</span>
          <span className="r c-w">Carried</span>
          <span className="r c-pnl">P&amp;L</span>
        </div>
        {list.map((p, i) => {
          const href = `/asset/${encodeURIComponent(p.rwaId)}`;
          return (
            <div
              key={p.mint}
              className={`pr pb${hover === p.mint ? " hl" : ""}`}
              style={{ "--i": Math.min(i, 12) } as CSSProperties}
              onClick={(e) => {
                if (!(e.target as HTMLElement).closest("a")) router.push(href);
              }}
              onMouseEnter={() => setHover(p.mint)}
              onMouseLeave={() => setHover(null)}
            >
              <span className="co">
                <Logo ticker={p.ticker} image={`/api/logo/${encodeURIComponent(p.mint)}`} size={30} />
                <span className="nm">
                  <b>
                    <Link href={href}>{p.assetName}</Link>
                  </b>
                  <em>
                    {p.tokenSymbol} <IssuerLogo name={p.issuerName} size={14} />
                  </em>
                </span>
              </span>
              <span className="r mono c-sh">{shares(p.shares)}</span>
              <span className="r mono tokc c-px">{usd(p.pricePerShareUsd)}</span>
              <span className="r mono">
                <Roll value={usd0(p.valueUsd)} />
                {p.valueUsd != null && <span className="sub">{((p.valueUsd / total) * 100).toFixed(1)}%</span>}
              </span>
              <span className="r mono c-real">
                <Roll value={usd0(p.realValueUsd)} />
              </span>
              <span className="r">
                <GapPill gap={p.gapPct} tradable={p.verdict === "premium"} />
              </span>
              <span className={`r mono car c-w${p.carriedUsd == null ? "" : p.carriedUsd >= 0 ? " up" : " down"}`}>
                {p.carriedUsd == null ? "–" : signed(p.carriedUsd)}
              </span>
              <PnlCell row={tracked.get(p.mint)} />
            </div>
          );
        })}
        {dust.length > 0 && (
          <button className="dust" type="button" aria-expanded={showDust} onClick={() => setShowDust((v) => !v)}>
            {showDust ? "Hide" : "Show"} {dust.length} position{dust.length > 1 ? "s" : ""} under $1
            <Svg>
              <path d="m4 6 4 4 4-4" />
            </Svg>
          </button>
        )}
      </section>
    </>
  );
}

function Start({ title, sub, ideas }: { title: string; sub: string; ideas: ReactNode }) {
  return (
    <section className="start" aria-label={title}>
      <div className="st-h">
        <span className="st-i" aria-hidden>
          <Svg>
            <rect x="2" y="4" width="12" height="9" rx="2.2" />
            <path d="M10.5 8.5h1.5" />
            <path d="M4 4l6-2 1 2" />
          </Svg>
        </span>
        <span className="st-t">
          <b>{title}</b>
          <span>{sub}</span>
        </span>
        <Link className="btn" href="/markets">
          Markets
        </Link>
      </div>
      {ideas}
    </section>
  );
}

function Loaded({ data, mine, onClear, ideas }: { data: HoldingsData; mine: boolean; onClear(): void; ideas: ReactNode }) {
  const pnl = useWalletPnl(data);
  return (
    <>
      <div className="who">
        <span className="tag">
          <i />
          {mine ? "Your wallet" : "Address"}
        </span>
        <code>{shortMint(data.owner)}</code>
        <a href={`https://solscan.io/account/${encodeURIComponent(data.owner)}`} target="_blank" rel="noopener noreferrer" aria-label={`View ${shortMint(data.owner)} on Solscan`}>
          Solscan
          <Svg>
            <path d="M5 11 11 5M6 5h5v5" />
          </Svg>
        </a>
        <button className="clr" type="button" onClick={onClear}>
          Clear
        </button>
      </div>
      <Summary data={data} pnl={pnl} />
      {data.impostors.length > 0 && <Lookalikes impostors={data.impostors} />}
      {data.impostorCheck === "partial" && <p className="note">Only the first 300 unknown tokens were checked for lookalikes.</p>}
      {data.impostorCheck === "unavailable" && <p className="note">The lookalike check is unavailable right now, so impostors may not be flagged.</p>}
      {data.balanceSource === "helius" && (
        <p className="note">{data.balancesComplete ? "Balances read from Helius because Jupiter is unavailable right now." : "Balances read from Helius because Jupiter is unavailable right now. This wallet holds many tokens, so some may be missing."}</p>
      )}
      {data.positions.length === 0 ? (
        <Start
          title="No tokenized stocks in this wallet"
          sub={data.impostors.length ? "Only verified issuer mints count. Lookalikes above are left out." : "Only verified issuer mints count."}
          ideas={ideas}
        />
      ) : (
        <Positions positions={data.positions} tracked={pnl.byMint} />
      )}
      <YourTrades pnl={pnl} />
    </>
  );
}

function Skeleton() {
  return (
    <div aria-hidden>
      <section className="hk" style={{ "--n": 4 } as CSSProperties}>
        {Array.from({ length: 4 }, (_, k) => (
          <div key={k}>
            <span className="skel" style={{ width: "50%", height: 12 }} />
            <span className="skel" style={{ width: "70%", height: 26 }} />
            <span className="skel" style={{ width: "40%", height: 12 }} />
          </div>
        ))}
      </section>
      <section className="ptable">
        {Array.from({ length: 4 }, (_, k) => (
          <div key={k} className="skrow">
            <span className="skel" style={{ width: 30, height: 30, borderRadius: 8 }} />
            <span className="skel" style={{ width: "35%", height: 14 }} />
            <span className="skel" style={{ width: "15%", height: 14, marginLeft: "auto" }} />
          </div>
        ))}
      </section>
    </div>
  );
}

export function HoldingsView({ ideas }: { ideas: ReactNode }) {
  const { publicKey, connected } = useWallet();
  const connectedAddress = connected && publicKey ? publicKey.toBase58() : null;
  const [address, setAddress] = useState("");
  const [touched, setTouched] = useState(false);
  const [state, setState] = useState<State>({ status: "idle" });
  const controller = useRef<AbortController | null>(null);
  const autoLoaded = useRef<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const refocus = useRef(false);
  const hintId = useId();

  const trimmed = address.trim();
  const problem = touched ? addressProblem(trimmed) : "";

  const load = async (owner: string) => {
    if (!owner) return;
    controller.current?.abort();
    const current = new AbortController();
    controller.current = current;
    setState({ status: "loading", owner });
    const result = await requestHoldings(owner, markMintsFor(owner), current.signal);
    if (current.signal.aborted) return;
    setState(result.ok ? { status: "ready", data: result.data } : { status: "error", owner, message: result.message });
  };

  useEffect(() => {
    if (!connectedAddress || autoLoaded.current === connectedAddress) return;
    autoLoaded.current = connectedAddress;
    setAddress(connectedAddress);
    setTouched(false);
    void load(connectedAddress);
  }, [connectedAddress]);

  useEffect(() => () => controller.current?.abort(), []);

  useEffect(() => {
    if (state.status !== "idle" || !refocus.current) return;
    refocus.current = false;
    input.current?.focus();
  }, [state.status]);

  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    setTouched(true);
    if (addressProblem(trimmed)) {
      input.current?.focus();
      return;
    }
    void load(trimmed);
  };

  const clear = () => {
    controller.current?.abort();
    setState({ status: "idle" });
    setAddress("");
    setTouched(false);
    refocus.current = true;
  };

  const loading = state.status === "loading";

  return (
    <>
      <div className="addr" hidden={state.status === "ready"}>
        <form onSubmit={onSubmit} noValidate>
          <label className="field">
            <span className="sr">Wallet address</span>
            <Svg>
              <rect x="2" y="4" width="12" height="9" rx="2.2" />
              <path d="M10.5 8.5h1.5" />
              <path d="M4 4l6-2 1 2" />
            </Svg>
            <input
              ref={input}
              className="inp"
              name="address"
              type="text"
              autoComplete="off"
              spellCheck={false}
              maxLength={44}
              placeholder="Paste any Solana wallet address"
              aria-describedby={hintId}
              aria-invalid={problem ? true : undefined}
              value={address}
              onChange={(e) => setAddress(e.target.value)}
              onBlur={() => setTouched(true)}
            />
          </label>
          <button className="btn pri" type="submit" disabled={!trimmed || loading} aria-busy={loading}>
            {loading ? "Checking" : "Check"}
          </button>
        </form>
        <button className="btn" type="button" onClick={() => (connectedAddress ? void load(connectedAddress) : openWallet())}>
          {connectedAddress ? "My wallet" : CONNECT_LABEL}
        </button>
      </div>
      <p className="hint" id={hintId} aria-live="polite" hidden={state.status === "ready"}>
        {problem}
      </p>

      <div aria-live="polite" aria-busy={loading}>
        {state.status === "idle" && (
          <Start title="Check any Solana wallet" sub="Paste an address or connect. Read only, nothing to sign." ideas={ideas} />
        )}
        {state.status === "loading" && (
          <>
            <p className="sr" role="status">
              Reading {shortMint(state.owner)} and checking every token against the verified registry.
            </p>
            <Skeleton />
          </>
        )}
        {state.status === "error" && (
          <div className="empty" role="alert">
            <b className="down">Couldn&apos;t load {shortMint(state.owner)}</b>
            <p>{state.message}</p>
            <button className="btn" type="button" onClick={() => void load(state.owner)}>
              Try again
            </button>
          </div>
        )}
        {state.status === "ready" && <Loaded data={state.data} mine={state.data.owner === connectedAddress} onClear={clear} ideas={ideas} />}
      </div>
    </>
  );
}
