"use client";

import { RollingNumber } from "@/components/rolling-number";
import { TokenLogo } from "@/components/token-logo";
import { useWallet } from "@solana/wallet-adapter-react";
import { ExternalLink, ShieldAlert } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { WalletButton } from "@/components/wallet/wallet-button";
import { formatAgo, formatPct, formatUsd, shortMint } from "@/lib/format";
import { cn } from "@/lib/utils";
import { verdictView } from "@/lib/verdict";
import { requestHoldings, type HoldingsData, type ImpostorView, type PositionView } from "./holdings-api";

type State = { status: "idle" } | { status: "loading"; owner: string } | { status: "error"; message: string } | { status: "ready"; data: HoldingsData };

const INPUT_CLASS =
  "num h-10 w-full min-w-0 rounded-full border-0 bg-card shadow-[0_0_0_1px_var(--border)] px-3 text-sm placeholder:text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none";
const BUTTON_CLASS =
  "inline-flex h-10 shrink-0 items-center justify-center rounded-lg bg-primary px-4 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/85 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background focus-visible:outline-none disabled:pointer-events-none disabled:opacity-50";
const LINK = "rounded-sm hover:underline underline-offset-4 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none";

function toneClass(tone: string): string {
  return tone === "premium" ? "text-premium" : tone === "discount" ? "text-discount" : "text-muted-foreground";
}

function signedUsd(value: number): string {
  const formatted = formatUsd(Math.abs(value));
  return value > 0 ? `+${formatted}` : value < 0 ? `−${formatted}` : formatted;
}

function formatShares(value: number): string {
  return value.toLocaleString("en-US", { maximumFractionDigits: value >= 100 ? 2 : 6 });
}

function SolscanToken({ mint, label }: { mint: string; label?: string }) {
  return (
    <a
      href={`https://solscan.io/token/${encodeURIComponent(mint)}`}
      target="_blank"
      rel="noopener noreferrer"
      className={cn(LINK, "num inline-flex items-center gap-1")}
    >
      {label ?? shortMint(mint)}
      <ExternalLink aria-hidden className="size-3" />
    </a>
  );
}

function ImpostorAlert({ impostors }: { impostors: ImpostorView[] }) {
  return (
    <section role="alert" aria-labelledby="impostor-heading" className="flex flex-col gap-3 rounded-xl border border-destructive/50 bg-destructive/5 p-4 sm:p-5">
      <h2 id="impostor-heading" className="flex items-center gap-2 text-base font-semibold text-destructive">
        <ShieldAlert aria-hidden className="size-5" />
        {impostors.length === 1 ? "1 lookalike token in this wallet" : `${impostors.length} lookalike tokens in this wallet`}
      </h2>
      <p className="max-w-prose text-sm text-muted-foreground">
        These copy the {impostors.some((i) => i.matchedBy === "symbol") ? "symbol" : "name"} of a real tokenized stock but are not the verified mint. They
        are not backed by the issuer. Do not buy more, and check where they came from.
      </p>
      <ul className="flex flex-col gap-3">
        {impostors.map((impostor) => {
          const real = impostor.lookalikeOf[0];
          return (
            <li key={impostor.mint} className="num flex flex-col gap-1 rounded-xl bg-raised px-3 py-2 text-sm">
              <span>
                <span className="font-medium"><RollingNumber value={formatShares(impostor.amount)} /></span> {impostor.symbol}{" "}
                <span className="text-muted-foreground">({impostor.name})</span>
              </span>
              <span className="text-xs text-muted-foreground">
                Fake mint <SolscanToken mint={impostor.mint} />. The real {real.tokenSymbol} by {real.issuerName} is{" "}
                <Link href={`/asset/${encodeURIComponent(real.rwaId)}`} className={cn(LINK, "text-foreground")}>
                  {shortMint(real.mint)}
                </Link>
                {impostor.lookalikeOf.length > 1 ? ` (and ${impostor.lookalikeOf.length - 1} more verified tokens)` : ""}.
              </span>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function Stat({ label, value, detail, tone }: { label: string; value: string; detail: string; tone?: string }) {
  return (
    <div className="flex flex-col gap-1 panel px-4 py-3">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className={cn("num text-2xl font-semibold tracking-[-0.03em]", tone)}>{value}</dd>
      <dd className="text-xs text-muted-foreground">{detail}</dd>
    </div>
  );
}

function CarriedCell({ position }: { position: PositionView }) {
  const view = verdictView(position);
  if (position.carriedUsd === null) return <span className="text-muted-foreground">{view.label}</span>;
  return (
    <span className="flex flex-col items-end">
      <span className={toneClass(view.tone)}>{signedUsd(position.carriedUsd)}</span>
      <span className="text-xs text-muted-foreground">
        {formatPct(position.gapPct)} · {view.tradable ? view.label : `${view.label}, not tradable`}
      </span>
    </span>
  );
}

function PositionsTable({ positions, now }: { positions: PositionView[]; now: number }) {
  const th = "px-3 py-2 text-right font-medium whitespace-nowrap";
  const td = "px-3 py-2 text-right whitespace-nowrap";
  return (
    <>
      <div className="panel hidden overflow-x-auto md:block">
        <table className="num w-full text-sm">
          <caption className="sr-only">Verified tokenized holdings</caption>
          <thead className="border-b bg-muted/40 text-xs text-muted-foreground">
            <tr>
              <th scope="col" className={cn(th, "text-left")}>
                Asset
              </th>
              <th scope="col" className={th}>
                Shares
              </th>
              <th scope="col" className={th}>
                Token value
              </th>
              <th scope="col" className={th}>
                Real value
              </th>
              <th scope="col" className={th}>
                Premium carried
              </th>
              <th scope="col" className={th}>
                Priced
              </th>
            </tr>
          </thead>
          <tbody className="divide-y">
            {positions.map((p) => (
              <tr key={p.mint} className="hover:bg-muted/30">
                <th scope="row" className="max-w-64 px-3 py-2 text-left font-normal">
                  <span className="flex items-center gap-2.5">
                    <TokenLogo mint={p.mint} ticker={p.ticker} size={28} />
                    <span className="min-w-0">
                      <Link href={`/asset/${encodeURIComponent(p.rwaId)}`} className={cn(LINK, "font-medium")}>
                        {p.ticker}
                      </Link>
                      <span className="block truncate text-xs text-muted-foreground">
                        {p.tokenSymbol} · {p.issuerName}
                      </span>
                    </span>
                  </span>
                </th>
                <td className={td}><RollingNumber value={formatShares(p.shares)} /></td>
                <td className={td}><RollingNumber value={formatUsd(p.valueUsd)} /></td>
                <td className={td}><RollingNumber value={formatUsd(p.realValueUsd)} /></td>
                <td className={td}>
                  <CarriedCell position={p} />
                </td>
                <td className={cn(td, "text-xs text-muted-foreground")}>{p.observedAt === null ? "No recent price" : formatAgo(p.observedAt, now)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <ul aria-label="Verified tokenized holdings" className="panel num flex flex-col divide-y md:hidden">
        {positions.map((p) => (
          <li key={p.mint} className="flex flex-col gap-2 px-4 py-3">
            <div className="flex items-start justify-between gap-3">
              <TokenLogo mint={p.mint} ticker={p.ticker} size={32} />
              <div className="min-w-0 flex-1">
                <Link href={`/asset/${encodeURIComponent(p.rwaId)}`} className={cn(LINK, "font-medium")}>
                  {p.ticker}
                </Link>
                <span className="block truncate text-xs text-muted-foreground">
                  {formatShares(p.shares)} {p.tokenSymbol} · {p.issuerName}
                </span>
              </div>
              <span className="text-right text-sm"><RollingNumber value={formatUsd(p.valueUsd)} /></span>
            </div>
            <div className="flex justify-between gap-3 text-xs">
              <span className="text-muted-foreground">Real value {formatUsd(p.realValueUsd)}</span>
              <CarriedCell position={p} />
            </div>
          </li>
        ))}
      </ul>
    </>
  );
}

function Results({ data }: { data: HoldingsData }) {
  const { summary, positions, impostors } = data;
  const carriedTone = summary.carriedUsd > 0 ? "text-premium" : summary.carriedUsd < 0 ? "text-discount" : undefined;
  const compared = summary.comparedValueUsd > 0;
  return (
    <div className="flex flex-col gap-6">
      {impostors.length > 0 && <ImpostorAlert impostors={impostors} />}
      {data.impostorCheck !== "complete" && (
        <p className="text-xs text-muted-foreground">
          {data.impostorCheck === "partial"
            ? "This wallet holds many tokens. Only the first 300 unknown tokens were checked for lookalikes."
            : "The lookalike check is unavailable right now, so impostor tokens may not be flagged."}
        </p>
      )}
      {positions.length === 0 ? (
        <div className="hatch flex flex-col gap-2 rounded-xl border border-dashed px-4 py-6 sm:px-6">
          <p className="text-sm font-medium">No verified tokenized stocks in this wallet</p>
          <p className="max-w-prose text-sm text-muted-foreground">
            Parallax recognizes {impostors.length > 0 ? "only verified mints, so the lookalikes above are not counted" : "verified mints from every issuer"}. Find an
            asset in Markets to see where it trades.
          </p>
          <Link href="/markets" className={cn(LINK, "self-start text-sm text-primary")}>
            Go to Markets
          </Link>
        </div>
      ) : (
        <>
          <dl className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <Stat
              label="Token value"
              value={formatUsd(summary.valueUsd)}
              detail={`${summary.pricedCount} priced${summary.unpricedCount > 0 ? `, ${summary.unpricedCount} without a recent price` : ""}`}
            />
            <Stat
              label="Real value"
              value={compared ? formatUsd(summary.realValueUsd) : "n/a"}
              detail={
                !compared
                  ? "None of these tokens has a real-world price to compare"
                  : summary.comparedValueUsd === summary.valueUsd
                    ? "The same shares at the real-world price"
                    : `For the ${formatUsd(summary.comparedValueUsd)} that has a real-world price`
              }
            />
            <Stat
              label={summary.carriedUsd < 0 ? "Discount held" : "Premium carried"}
              value={compared ? signedUsd(summary.carriedUsd) : "n/a"}
              tone={compared ? carriedTone : undefined}
              detail={
                !compared
                  ? "Needs a real-world price"
                  : summary.carriedUsd >= 0
                    ? "Paid above the real price, at risk if the gap closes"
                    : "Held below the real price"
              }
            />
          </dl>
          <PositionsTable positions={positions} now={data.observedAt} />
          <p className="text-xs text-muted-foreground">
            Shares include each token&apos;s dividend multiplier. Outside market hours the gap is drift against the last close, not a tradable premium.
          </p>
        </>
      )}
    </div>
  );
}

export function HoldingsView() {
  const { publicKey, connected } = useWallet();
  const connectedAddress = connected && publicKey ? publicKey.toBase58() : null;
  const [address, setAddress] = useState("");
  const [state, setState] = useState<State>({ status: "idle" });
  const controller = useRef<AbortController | null>(null);
  const autoLoaded = useRef<string | null>(null);

  const load = async (owner: string) => {
    const trimmed = owner.trim();
    if (!trimmed) return;
    controller.current?.abort();
    const current = new AbortController();
    controller.current = current;
    setState({ status: "loading", owner: trimmed });
    const result = await requestHoldings(trimmed, current.signal);
    if (current.signal.aborted) return;
    setState(result.ok ? { status: "ready", data: result.data } : { status: "error", message: result.message });
  };

  useEffect(() => {
    if (!connectedAddress || autoLoaded.current === connectedAddress) return;
    autoLoaded.current = connectedAddress;
    setAddress(connectedAddress);
    void load(connectedAddress);
  }, [connectedAddress]);

  useEffect(() => () => controller.current?.abort(), []);

  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    void load(address);
  };

  return (
    <div className="flex flex-col gap-8">
      <form onSubmit={onSubmit} className="flex flex-col gap-3 panel p-4 sm:p-5">
        <label htmlFor="holdings-address" className="text-sm font-medium">
          Wallet address
        </label>
        <div className="flex flex-col gap-2 sm:flex-row">
          <input
            id="holdings-address"
            value={address}
            onChange={(event) => setAddress(event.target.value)}
            placeholder="Paste any Solana wallet address…"
            autoComplete="off"
            spellCheck={false}
            inputMode="text"
            maxLength={44}
            className={INPUT_CLASS}
          />
          <button type="submit" disabled={!address.trim() || state.status === "loading"} aria-busy={state.status === "loading"} className={BUTTON_CLASS}>
            {state.status === "loading" ? "Checking" : "Check wallet"}
          </button>
        </div>
        <div className="flex flex-wrap items-center gap-3 text-xs text-muted-foreground">
          {connectedAddress ? <span>Showing your connected wallet by default. Read only, nothing to sign.</span> : <span>Or connect a wallet. Read only, nothing to sign.</span>}
          {!connectedAddress && <WalletButton />}
        </div>
      </form>

      <div aria-live="polite" aria-busy={state.status === "loading"}>
        {state.status === "loading" && (
          <p role="status" className="text-sm text-muted-foreground">
            Reading {shortMint(state.owner)} and checking every token against the verified registry.
          </p>
        )}
        {state.status === "error" && (
          <p role="alert" className="text-sm text-destructive">
            {state.message}
          </p>
        )}
        {state.status === "ready" && <Results data={state.data} />}
      </div>
    </div>
  );
}
