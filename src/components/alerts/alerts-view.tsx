"use client";

import { TokenLogo } from "@/components/token-logo";
import { BellRing, Send } from "lucide-react";
import { useSearchParams } from "next/navigation";
import { useId, useMemo, useState, type FormEvent } from "react";
import { z } from "zod";
import { cn } from "@/lib/utils";

export interface AlertTokenOption {
  mint: string;
  symbol: string;
  issuer: string;
  ticker: string;
  name: string;
}

type Direction = "discount" | "premium";
type State =
  | { status: "idle" }
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "ready"; link: string; expiresAt: number; description: string };

const responseSchema = z.object({ link: z.url().startsWith("https://t.me/"), expiresAt: z.number(), description: z.string() });
const errorSchema = z.object({ error: z.string() });

const INPUT_CLASS =
  "h-10 w-full min-w-0 rounded-full border-0 bg-card shadow-[0_0_0_1px_var(--border)] px-3 text-sm placeholder:text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none";
const BUTTON_CLASS =
  "inline-flex h-10 shrink-0 items-center justify-center gap-2 rounded-lg bg-primary px-4 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/85 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background focus-visible:outline-none disabled:pointer-events-none disabled:opacity-50";
const MAX_MATCHES = 8;

function matches(options: AlertTokenOption[], query: string): AlertTokenOption[] {
  const q = query.trim().toLowerCase();
  if (!q) return [];
  const scored = options
    .map((option) => {
      const symbol = option.symbol.toLowerCase();
      const ticker = option.ticker.toLowerCase();
      const rank =
        symbol === q || ticker === q ? 0 : symbol.startsWith(q) || ticker.startsWith(q) ? 1 : option.name.toLowerCase().includes(q) || symbol.includes(q) ? 2 : -1;
      return { option, rank };
    })
    .filter((item) => item.rank >= 0)
    .sort((a, b) => a.rank - b.rank || a.option.symbol.localeCompare(b.option.symbol));
  return scored.slice(0, MAX_MATCHES).map((item) => item.option);
}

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

function Segmented({ value, onChange, label }: { value: Direction; onChange(value: Direction): void; label: string }) {
  const options: { value: Direction; label: string }[] = [
    { value: "discount", label: "Below real price" },
    { value: "premium", label: "Above real price" },
  ];
  return (
    <fieldset className="flex flex-col gap-1.5">
      <legend className="mb-1.5 text-sm font-medium">{label}</legend>
      <div className="grid grid-cols-2 gap-1 rounded-full border-0 bg-card shadow-[0_0_0_1px_var(--border)] p-1">
        {options.map((option) => (
          <label
            key={option.value}
            className={cn(
              "cursor-pointer rounded-md px-3 py-1.5 text-center text-sm transition-colors has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring",
              value === option.value ? "bg-secondary font-medium text-foreground" : "text-muted-foreground hover:text-foreground",
            )}
          >
            <input type="radio" name="direction" value={option.value} checked={value === option.value} onChange={() => onChange(option.value)} className="sr-only" />
            {option.label}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

export function AlertsView({ options }: { options: AlertTokenOption[] }) {
  const params = useSearchParams();
  const initial = options.find((option) => option.mint === params.get("mint")) ?? null;
  const [selected, setSelected] = useState<AlertTokenOption | null>(initial);
  const [query, setQuery] = useState("");
  const [direction, setDirection] = useState<Direction>(params.get("side") === "premium" ? "premium" : "discount");
  const [threshold, setThreshold] = useState("1");
  const [minSize, setMinSize] = useState("0");
  const [state, setState] = useState<State>({ status: "idle" });
  const found = useMemo(() => matches(options, query), [options, query]);
  const ids = { search: useId(), threshold: useId(), size: useId(), results: useId() };

  const thresholdPct = Number(threshold);
  const minSizeUsd = minSize.trim() === "" ? 0 : Number(minSize);
  const valid = selected !== null && Number.isFinite(thresholdPct) && thresholdPct >= 0.1 && thresholdPct <= 20 && Number.isFinite(minSizeUsd) && minSizeUsd >= 0 && minSizeUsd <= 50_000;

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!valid || !selected) return;
    setState({ status: "loading" });
    setState(await createAlert({ mint: selected.mint, direction, thresholdPct, minSizeUsd }));
  }

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,22rem)]">
      <form onSubmit={submit} className="flex flex-col gap-5 panel p-4 sm:p-5">
        <div className="flex flex-col gap-1.5">
          <label htmlFor={ids.search} className="text-sm font-medium">
            Token
          </label>
          {selected ? (
            <div className="flex items-center justify-between gap-3 rounded-xl bg-raised px-3 py-2">
              <span className="flex min-w-0 items-center gap-2.5 truncate text-sm">
                <TokenLogo mint={selected.mint} ticker={selected.symbol} size={24} />
                <span className="font-medium">{selected.symbol}</span>
                <span className="text-muted-foreground">
                  {" "}
                  {selected.issuer} · {selected.name} ({selected.ticker})
                </span>
              </span>
              <button
                type="button"
                onClick={() => {
                  setSelected(null);
                  setState({ status: "idle" });
                }}
                className="shrink-0 rounded-sm text-sm text-muted-foreground hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
              >
                Change
              </button>
            </div>
          ) : (
            <>
              <input
                id={ids.search}
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Search a ticker or token, e.g. TSLA or NVDAx…"
                autoComplete="off"
                aria-controls={ids.results}
                className={INPUT_CLASS}
              />
              <ul id={ids.results} aria-label="Matching tokens" className="flex flex-col">
                {found.map((option) => (
                  <li key={option.mint}>
                    <button
                      type="button"
                      onClick={() => {
                        setSelected(option);
                        setQuery("");
                      }}
                      className="flex w-full items-center gap-2.5 rounded-md px-2 py-1.5 text-left text-sm hover:bg-secondary focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                    >
                      <TokenLogo mint={option.mint} ticker={option.symbol} size={22} />
                      <span className="font-medium">{option.symbol}</span>
                      <span className="truncate text-muted-foreground">
                        {option.issuer} · {option.name}
                      </span>
                    </button>
                  </li>
                ))}
                {query.trim() !== "" && found.length === 0 && <li className="px-2 py-1.5 text-sm text-muted-foreground">No verified token matches.</li>}
              </ul>
            </>
          )}
        </div>

        <Segmented label="Alert when the token trades" value={direction} onChange={setDirection} />

        <div className="grid gap-4 sm:grid-cols-2">
          <div className="flex flex-col gap-1.5">
            <label htmlFor={ids.threshold} className="text-sm font-medium">
              By at least (%)
            </label>
            <input
              id={ids.threshold}
              type="number"
              inputMode="decimal"
              min={0.1}
              max={20}
              step={0.1}
              value={threshold}
              onChange={(event) => setThreshold(event.target.value)}
              className={cn(INPUT_CLASS, "num")}
            />
          </div>
          <div className="flex flex-col gap-1.5">
            <label htmlFor={ids.size} className="text-sm font-medium">
              Fillable after costs, at least ($)
            </label>
            <input
              id={ids.size}
              type="number"
              inputMode="numeric"
              min={0}
              max={50000}
              step={500}
              value={minSize}
              onChange={(event) => setMinSize(event.target.value)}
              className={cn(INPUT_CLASS, "num")}
            />
          </div>
        </div>
        <p className="text-xs text-muted-foreground">
          Alerts only fire while the US market is open, when the gap is a tradable premium. Set a size above 0 to also require that much to be fillable with a
          positive net edge on the last Jupiter quote ladder.
        </p>

        <button type="submit" disabled={!valid || state.status === "loading"} className={cn(BUTTON_CLASS, "self-start")}>
          <BellRing aria-hidden className="size-4" />
          {state.status === "loading" ? "Creating" : "Create alert"}
        </button>
      </form>

      <aside aria-live="polite" className="panel flex flex-col gap-3 p-5 sm:p-6">
        {state.status === "ready" ? (
          <>
            <h2 className="text-base font-semibold">One more step</h2>
            <p className="text-sm text-muted-foreground">{state.description}.</p>
            <a href={state.link} target="_blank" rel="noopener noreferrer" className={cn(BUTTON_CLASS, "self-start")}>
              <Send aria-hidden className="size-4" />
              Turn on in Telegram
            </a>
            <p className="text-xs text-muted-foreground">
              Opens the Parallax bot. Tap Start and the alert is on. The link works once and expires at{" "}
              {new Date(state.expiresAt).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" })}.
            </p>
          </>
        ) : state.status === "error" ? (
          <p role="alert" className="text-sm text-destructive">
            {state.message}
          </p>
        ) : (
          <>
            <h2 className="text-base font-semibold">How it works</h2>
            <ol className="flex list-decimal flex-col gap-2 pl-4 text-sm text-muted-foreground">
              <li>Pick a token and a rule.</li>
              <li>Open the link in Telegram and tap Start. No account or wallet needed.</li>
              <li>You get one message when the rule is met, with the prices and a link to review the trade. It re-arms once the gap closes.</li>
            </ol>
            <p className="text-xs text-muted-foreground">In the bot, /alerts lists your alerts and /stop turns one off. Up to 10 per chat.</p>
          </>
        )}
      </aside>
    </div>
  );
}
