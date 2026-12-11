"use client";

import { RollingNumber } from "@/components/rolling-number";
import { RefreshCw } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import { formatCompactUsd, formatUsd } from "@/lib/format";
import { LADDER_SIZES_USD, TRADE_MAX_USD, TRADE_MIN_USD, type QuoteRequest, type QuoteResponse, type TradeSide } from "@/lib/trade/types";
import { cn } from "@/lib/utils";
import { quoteMatchesRequest, requestQuote } from "./api";
import { LivePanel } from "./live-panel";
import { PaperPanel } from "./paper-panel";
import { QuoteSummary } from "./quote-summary";
import { localDeadline, nextRefreshDelay, parseSizeInput, PREVIEW_DEBOUNCE_MS, type TicketDefaults } from "./ticket-model";

interface PreviewData {
  quote: QuoteResponse;
  deadline: number;
  request: QuoteRequest;
}

type Preview =
  | { status: "idle" | "loading" | "ok"; data: PreviewData | null }
  | { status: "error"; data: PreviewData | null; message: string; request: QuoteRequest };

interface TradeTicketProps {
  mint: string;
  tokenSymbol: string;
  defaults: TicketDefaults;
}

function sameRequest(a: QuoteRequest, b: QuoteRequest): boolean {
  return a.mint === b.mint && a.side === b.side && a.sizeUsd === b.sizeUsd;
}

const FOCUS_RING = "focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background focus-visible:outline-none";

export function TradeTicket({ mint, tokenSymbol, defaults }: TradeTicketProps) {
  const [side, setSide] = useState<TradeSide>(defaults.side);
  const [sizeInput, setSizeInput] = useState(defaults.sizeInput);
  const [sizeTouched, setSizeTouched] = useState(false);
  const [paperMode, setPaperMode] = useState(true);
  const [preview, setPreview] = useState<Preview>({ status: "idle", data: null });
  const [refreshNonce, setRefreshNonce] = useState(0);
  const [now, setNow] = useState(0);
  const immediate = useRef(false);
  const sizeId = useId();
  const sizeHelpId = useId();
  const sizeErrorId = useId();
  const sideName = useId();
  const paperId = useId();

  const parsedSize = parseSizeInput(sizeInput);
  const sizeUsd = parsedSize.ok ? parsedSize.value : null;
  const currentRequest: QuoteRequest | null = sizeUsd === null ? null : { mint, side, sizeUsd };

  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);

  useEffect(() => {
    if (sizeUsd === null) return;
    const request: QuoteRequest = { mint, side, sizeUsd };
    const controller = new AbortController();
    let refreshTimer: ReturnType<typeof setTimeout> | undefined;
    let removeVisibilityListener: (() => void) | undefined;
    const delay = immediate.current ? 0 : PREVIEW_DEBOUNCE_MS;
    immediate.current = false;

    const scheduleRefresh = (wait: number) => {
      refreshTimer = setTimeout(() => {
        const bump = () => {
          immediate.current = true;
          setRefreshNonce((n) => n + 1);
        };
        if (document.visibilityState !== "hidden") return bump();
        const onVisible = () => {
          if (document.visibilityState === "hidden") return;
          document.removeEventListener("visibilitychange", onVisible);
          bump();
        };
        document.addEventListener("visibilitychange", onVisible);
        removeVisibilityListener = () => document.removeEventListener("visibilitychange", onVisible);
      }, wait);
    };

    const debounce = setTimeout(async () => {
      setPreview((prev) => ({ status: "loading", data: prev.data }));
      let result;
      try {
        result = await requestQuote(request, controller.signal);
      } catch {
        return;
      }
      const receivedAt = Date.now();
      if (!result.ok) {
        setPreview((prev) => ({ status: "error", data: prev.data, message: result.message, request }));
        return;
      }
      if (!quoteMatchesRequest(result.data, request)) {
        setPreview((prev) => ({ status: "error", data: prev.data, message: "The quote did not match your request. Try again.", request }));
        return;
      }
      const deadline = localDeadline({ expiresAt: result.data.expiresAt, observedAt: result.data.observedAt, serverNow: result.serverNow, receivedAt });
      setNow(receivedAt);
      setPreview({ status: "ok", data: { quote: result.data, deadline, request } });
      scheduleRefresh(nextRefreshDelay(deadline, receivedAt));
    }, delay);

    return () => {
      clearTimeout(debounce);
      clearTimeout(refreshTimer);
      removeVisibilityListener?.();
      controller.abort();
    };
  }, [mint, side, sizeUsd, refreshNonce]);

  const retry = () => {
    immediate.current = true;
    setRefreshNonce((n) => n + 1);
  };

  const shown = preview.data && currentRequest && sameRequest(preview.data.request, currentRequest) ? preview.data : null;
  const remainingMs = shown ? shown.deadline - now : 0;
  const errorForCurrent = preview.status === "error" && currentRequest && sameRequest(preview.request, currentRequest) ? preview.message : null;
  const loading = preview.status === "loading" && currentRequest !== null;
  const quoteUsable = shown !== null && remainingMs > 0 && errorForCurrent === null;
  const showSizeError = !parsedSize.ok && (sizeTouched || sizeInput.trim() !== "");

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,24rem)]">
      <div className="flex flex-col gap-6 panel p-4 sm:p-6">
        <fieldset className="flex flex-col gap-2">
          <legend className="mb-2 text-sm font-medium">Side</legend>
          <div className="grid grid-cols-2 gap-1 rounded-lg border bg-background p-1">
            {(["buy", "sell"] as const).map((option) => (
              <label
                key={option}
                className={cn(
                  "flex h-10 cursor-pointer items-center justify-center rounded-md text-sm font-medium transition-colors has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring",
                  side === option ? "bg-raised text-foreground shadow-sm ring-1 ring-border" : "text-muted-foreground hover:text-foreground",
                )}
              >
                <input type="radio" name={sideName} value={option} checked={side === option} onChange={() => setSide(option)} className="sr-only" />
                {option === "buy" ? "Buy" : "Sell"} <span className="num ml-1">{tokenSymbol}</span>
              </label>
            ))}
          </div>
        </fieldset>

        <div className="flex flex-col gap-2">
          <label htmlFor={sizeId} className="text-sm font-medium">
            Size in USD
          </label>
          <div className="relative">
            <span aria-hidden className="num pointer-events-none absolute inset-y-0 left-3 flex items-center text-muted-foreground">
              $
            </span>
            <input
              id={sizeId}
              type="text"
              inputMode="decimal"
              autoComplete="off"
              spellCheck={false}
              value={sizeInput}
              onChange={(event) => setSizeInput(event.target.value)}
              onBlur={() => setSizeTouched(true)}
              aria-invalid={showSizeError || undefined}
              aria-describedby={showSizeError ? `${sizeErrorId} ${sizeHelpId}` : sizeHelpId}
              className={cn(
                "num h-11 w-full rounded-lg border bg-background pr-3 pl-7 text-base transition-colors",
                FOCUS_RING,
                showSizeError && "border-destructive",
              )}
            />
          </div>
          {showSizeError && !parsedSize.ok && (
            <p id={sizeErrorId} className="text-xs text-destructive">
              {parsedSize.error}
            </p>
          )}
          <p id={sizeHelpId} className="text-xs text-muted-foreground">
            Between {formatUsd(TRADE_MIN_USD)} and {formatCompactUsd(TRADE_MAX_USD)}.
          </p>
          <div className="flex flex-wrap gap-2" role="group" aria-label="Quick sizes">
            {LADDER_SIZES_USD.map((preset) => (
              <button
                key={preset}
                type="button"
                onClick={() => {
                  setSizeInput(String(preset));
                  setSizeTouched(true);
                }}
                aria-pressed={sizeUsd === preset}
                className={cn(
                  "num h-10 min-w-14 rounded-lg border px-3 text-sm transition-colors",
                  FOCUS_RING,
                  sizeUsd === preset ? "border-primary bg-primary/10 text-foreground" : "text-muted-foreground hover:bg-muted hover:text-foreground",
                )}
              >
                <RollingNumber value={formatCompactUsd(preset)} />
              </button>
            ))}
          </div>
        </div>

        <section aria-labelledby="preview-heading" aria-busy={loading} className="flex flex-col gap-4 border-t pt-5">
          <div className="flex items-center justify-between gap-3">
            <h2 id="preview-heading" className="text-sm font-semibold">
              Live preview
            </h2>
            <span className="text-xs text-muted-foreground" aria-hidden>
              {loading ? "Updating" : shown ? "Jupiter quote" : ""}
            </span>
          </div>
          <p className="sr-only" role="status" aria-live="polite">
            {loading
              ? "Getting a quote"
              : errorForCurrent
                ? errorForCurrent
                : shown
                  ? `Quote ready: pay ${formatUsd(shown.quote.input.usd)}, price per share ${formatUsd(shown.quote.effectivePricePerShareUsd)}`
                  : ""}
          </p>
          {errorForCurrent && (
            <div role="alert" className="flex flex-col items-start gap-3 rounded-lg border border-destructive/40 p-4">
              <p className="text-sm text-destructive">{errorForCurrent}</p>
              <button
                type="button"
                onClick={retry}
                disabled={loading}
                className={cn("inline-flex h-10 items-center gap-2 rounded-lg border px-4 text-sm font-medium hover:bg-muted disabled:opacity-50", FOCUS_RING)}
              >
                <RefreshCw aria-hidden className="size-4" />
                Try again
              </button>
            </div>
          )}
          {shown ? (
            <div className={cn("transition-opacity", loading && "opacity-60")}>
              <QuoteSummary quote={shown.quote} remainingMs={remainingMs} />
            </div>
          ) : (
            !errorForCurrent && (
              <PreviewPlaceholder loading={loading || (currentRequest !== null && preview.status !== "error")} invalid={currentRequest === null} />
            )
          )}
          <p className="text-xs text-muted-foreground">Preview only. Refreshes when the quote expires, at most every 10 seconds.</p>
        </section>
      </div>

      <div className="flex flex-col gap-4 panel p-4 sm:p-6">
        <div className="flex items-center justify-between gap-4">
          <span id={paperId} className="text-sm font-medium">
            Paper trade <span className="font-normal text-muted-foreground">(no wallet, no funds)</span>
          </span>
          <button
            type="button"
            role="switch"
            aria-checked={paperMode}
            aria-labelledby={paperId}
            onClick={() => setPaperMode((value) => !value)}
            className={cn("inline-flex h-10 shrink-0 items-center justify-center rounded-full px-1", FOCUS_RING)}
          >
            <span
              aria-hidden
              className={cn("flex h-6 w-11 items-center rounded-full border p-0.5 transition-colors", paperMode ? "border-primary bg-primary" : "bg-muted")}
            >
              <span
                className={cn(
                  "size-4 rounded-full transition-transform motion-reduce:transition-none",
                  paperMode ? "translate-x-5 bg-primary-foreground" : "bg-foreground",
                )}
              />
            </span>
          </button>
        </div>
        {!paperMode && <p className="text-xs text-muted-foreground">Live mode. You sign every transaction in your own wallet.</p>}
        {paperMode ? (
          <PaperPanel mint={mint} tokenSymbol={tokenSymbol} quote={shown?.quote ?? null} quoteUsable={quoteUsable} />
        ) : (
          <LivePanel mint={mint} side={side} sizeUsd={sizeUsd} now={now} onClockSync={setNow} />
        )}
      </div>
    </div>
  );
}

function PreviewPlaceholder({ loading, invalid }: { loading: boolean; invalid: boolean }) {
  if (invalid) return <p className="text-sm text-muted-foreground">Enter a valid size to see a quote.</p>;
  return (
    <div aria-hidden className="grid grid-cols-2 gap-4">
      {Array.from({ length: 6 }, (_, index) => (
        <span key={index} className={cn("h-10 rounded-md bg-muted", loading && "motion-safe:animate-pulse")} />
      ))}
    </div>
  );
}
