"use client";

import Image from "next/image";
import { useRouter } from "next/navigation";
import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { compactUsd, usd } from "@/components/app/fmt";
import { usePageShortcuts } from "@/components/app/page-keys";
import { Roll } from "@/components/app/roll";
import { toast } from "@/components/app/toast";
import { Glyph } from "@/components/asset/glyphs";
import { LADDER_SIZES_USD, TRADE_MAX_USD, TRADE_MIN_USD, type QuoteRequest, type QuoteResponse, type TradeSide } from "@/lib/trade/types";
import type { Eligibility } from "@/lib/geo";
import { quoteMatchesRequest, requestQuote } from "./api";
import { CompareHint } from "./compare-hint";
import { GapHero, type MarketInfo } from "./drift-note";
import { LiveGo, ReceiptList, SignSteps, useLiveTrade } from "./live-panel";
import { PaperGo, PaperLedger, usePaper } from "./paper-panel";
import { Countdown, QuoteDetails, QuoteLine } from "./quote-summary";
import { formatTokenAmount, localDeadline, nextRefreshDelay, parseSizeInput, PREVIEW_DEBOUNCE_MS, type TicketDefaults } from "./ticket-model";
import { TokenPicker } from "./token-picker";
import { TradeContext } from "./trade-context";
import type { TradeToken } from "./trade-data";

interface PreviewData {
  quote: QuoteResponse;
  deadline: number;
  issuedAt: number;
  request: QuoteRequest;
}

type Preview =
  | { status: "idle" | "loading" | "ok"; data: PreviewData | null }
  | { status: "error"; data: PreviewData | null; message: string; request: QuoteRequest };

interface TradeTicketProps {
  mint: string;
  tokenSymbol: string;
  defaults: TicketDefaults;
  tokens: TradeToken[];
  current: TradeToken;
  assetName: string;
  preIpo: boolean;
  rwaId: string;
  eligibility: Eligibility;
  market: MarketInfo;
}

function sameRequest(a: QuoteRequest, b: QuoteRequest): boolean {
  return a.mint === b.mint && a.side === b.side && a.sizeUsd === b.sizeUsd;
}

const SHORTCUTS = [
  ["B", "Buy side"],
  ["S", "Sell side"],
] as const;

const STICKY_MIN_TOP_PX = 88;
const STICKY_BOTTOM_GAP_PX = 16;

// Keeps the ticket centred in the viewport while the side column scrolls. A ticket taller than the space below the
// header gets a negative top instead, so its bottom (the submit button) stays reachable.
function useCenteredSticky() {
  const ref = useRef<HTMLElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const place = () => {
      const room = window.innerHeight;
      const height = el.offsetHeight;
      const centred = (room - height) / 2;
      const top = height + STICKY_MIN_TOP_PX + STICKY_BOTTOM_GAP_PX > room ? room - height - STICKY_BOTTOM_GAP_PX : Math.max(STICKY_MIN_TOP_PX, centred);
      el.style.setProperty("--stk", `${Math.round(top)}px`);
    };
    place();
    const observer = new ResizeObserver(place);
    observer.observe(el);
    window.addEventListener("resize", place);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", place);
    };
  }, []);
  return ref;
}

export function TradeTicket({ mint, tokenSymbol, defaults, tokens, current, assetName, preIpo, rwaId, eligibility, market }: TradeTicketProps) {
  const router = useRouter();
  const [side, setSide] = useState<TradeSide>(defaults.side);
  const [sizeInput, setSizeInput] = useState(defaults.sizeInput);
  const [sizeTouched, setSizeTouched] = useState(false);
  const [paperMode, setPaperMode] = useState(true);
  const [preview, setPreview] = useState<Preview>({ status: "idle", data: null });
  const [refreshNonce, setRefreshNonce] = useState(0);
  const [now, setNow] = useState(0);
  const [flipped, setFlipped] = useState(false);
  const immediate = useRef(false);
  const seg = useRef<HTMLDivElement>(null);
  const ind = useRef<HTMLSpanElement>(null);
  const sizeRef = useRef<HTMLInputElement>(null);
  const ticketRef = useCenteredSticky();
  const sizeId = useId();
  const sizeHelpId = useId();
  const sizeErrorId = useId();

  const parsedSize = parseSizeInput(sizeInput);
  const sizeUsd = parsedSize.ok ? parsedSize.value : null;
  const currentRequest: QuoteRequest | null = sizeUsd === null ? null : { mint, side, sizeUsd };

  usePageShortcuts(SHORTCUTS);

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
      setPreview({ status: "ok", data: { quote: result.data, deadline, issuedAt: receivedAt, request } });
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

  const live = useLiveTrade({ mint, side, sizeUsd, now, onClockSync: setNow });
  const paper = usePaper({ mint, tokenSymbol, quote: shown?.quote ?? null, quoteUsable });
  const liveReview = !paperMode && live.review !== null;

  useLayoutEffect(() => {
    const button = seg.current?.querySelector<HTMLElement>('[aria-pressed="true"]');
    if (!button || !ind.current) return;
    ind.current.style.width = `${button.offsetWidth}px`;
    ind.current.style.transform = `translateX(${button.offsetLeft}px)`;
  }, [side]);

  useEffect(() => {
    const place = () => {
      const button = seg.current?.querySelector<HTMLElement>('[aria-pressed="true"]');
      if (!button || !ind.current) return;
      ind.current.style.width = `${button.offsetWidth}px`;
      ind.current.style.transform = `translateX(${button.offsetLeft}px)`;
    };
    window.addEventListener("resize", place);
    return () => window.removeEventListener("resize", place);
  }, []);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey || event.defaultPrevented) return;
      const target = event.target as HTMLElement | null;
      if (target?.closest("input, textarea, select, [contenteditable], [role=dialog]")) return;
      const key = event.key.toLowerCase();
      if (key === "b") setSide("buy");
      else if (key === "s") setSide("sell");
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

  function togglePaper() {
    if (live.pending) return;
    if (!paperMode) live.reset();
    const next = !paperMode;
    setPaperMode(next);
    toast(next ? "Paper mode: no wallet, no funds" : "Live mode: you sign in your own wallet");
  }

  function pick(token: TradeToken) {
    const query = new URLSearchParams({ side });
    if (sizeUsd !== null) query.set("size", String(sizeUsd));
    router.replace(`/trade/${encodeURIComponent(token.mint)}?${query}`, { scroll: false });
    toast(`Switched to ${token.issuerName} ${token.symbol}`);
  }


  const stateLabel = currentRequest === null ? "Needs a valid size" : errorForCurrent ? "No quote" : loading ? (shown ? "Updating" : "Waiting for Jupiter") : shown ? "Jupiter quote" : "Waiting for Jupiter";
  const picker = <TokenPicker tokens={tokens} current={current} assetName={assetName} preIpo={preIpo} onPick={pick} />;
  const usdc = (
    <span className="coinchip">
      <Image src="/coins/usdc.png" alt="" width={22} height={22} />
      <b className="mono">USDC</b>
    </span>
  );
  const quote = shown?.quote ?? null;
  const waiting = currentRequest !== null && !errorForCurrent;

  return (
    <div className="tg">
      <section ref={ticketRef} className={`panel sw${paperMode ? " paper" : ""}`} aria-label="Trade ticket">
        <div className="sw-top">
          <div className="seg sides" ref={seg} role="group" aria-label="Side">
            <span className="ind" ref={ind} />
            {(["buy", "sell"] as const).map((option) => (
              <button key={option} type="button" aria-pressed={side === option} onClick={() => setSide(option)}>
                {option === "buy" ? "Buy" : "Sell"}
              </button>
            ))}
          </div>
          <div className="mode" role="group" aria-label="Mode" aria-describedby="modeHelp">
            {([true, false] as const).map((option) => (
              <button
                key={String(option)}
                type="button"
                aria-pressed={paperMode === option}
                disabled={live.pending}
                onClick={() => paperMode !== option && togglePaper()}
              >
                {option ? "Paper" : "Live"}
              </button>
            ))}
          </div>
        </div>

        <div className="legs">
          <div
            className={`tleg pay${showSizeError ? " bad" : ""}`}
            onClick={(event) => !(event.target as HTMLElement).closest("button, input, a, [role=listbox]") && sizeRef.current?.focus()}
          >
            <div className="leg-h">
              <label htmlFor={sizeId}>You pay</label>
              <span id={sizeHelpId}>
                {side === "buy" ? "USDC" : `USD value of ${tokenSymbol}`} · {usd(TRADE_MIN_USD).replace(".00", "")} to {compactUsd(TRADE_MAX_USD)}
              </span>
            </div>
            <div className="leg-r">
              <span className="cur" aria-hidden="true">
                $
              </span>
              <input
                ref={sizeRef}
                id={sizeId}
                type="text"
                inputMode="decimal"
                autoComplete="off"
                spellCheck={false}
                enterKeyHint="go"
                value={sizeInput}
                onChange={(event) => setSizeInput(event.target.value)}
                onBlur={() => setSizeTouched(true)}
                onKeyDown={(event) => {
                  if (event.key !== "Enter") return;
                  event.preventDefault();
                  setSizeTouched(true);
                  if (parsedSize.ok) retry();
                }}
                aria-invalid={showSizeError}
                aria-describedby={showSizeError ? sizeErrorId : sizeHelpId}
              />
              {side === "buy" ? usdc : picker}
            </div>
            <div className="leg-f">
              {showSizeError && !parsedSize.ok ? (
                <p className="err" id={sizeErrorId} role="alert">
                  {parsedSize.error}
                </p>
              ) : (
                <span className="sub">
                  {quote ? (
                    <>
                      Exactly <Roll className={`mono${side === "sell" ? " tokc" : ""}`} value={formatTokenAmount(quote.input.amountUi, quote.input.decimals)} /> {quote.input.symbol}
                      {side === "sell" && <> · ≈ <Roll className="mono" value={usd(quote.input.usd)} /></>}
                    </>
                  ) : side === "sell" ? (
                    "Token amount set by the quote"
                  ) : (
                    "From your wallet"
                  )}
                </span>
              )}
              <div className="sizes" role="group" aria-label="Quick sizes">
                {LADDER_SIZES_USD.map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    aria-pressed={sizeUsd === preset}
                    onClick={() => {
                      setSizeInput(String(preset));
                      setSizeTouched(true);
                    }}
                  >
                    {compactUsd(preset)}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <button
            type="button"
            className={`flip${flipped ? " spin" : ""}`}
            aria-label={`Switch to ${side === "buy" ? "sell" : "buy"}`}
            onClick={() => {
              setSide(side === "buy" ? "sell" : "buy");
              setFlipped((value) => !value);
            }}
          >
            <Glyph name="swap" />
          </button>

          <div className="tleg get">
            <div className="leg-h">
              <span>You receive</span>
              <span className="stt">
                {(loading || (currentRequest !== null && !shown && !errorForCurrent)) && <i aria-hidden />}
                {stateLabel}
              </span>
            </div>
            <div className="leg-r">
              <output className={`qty mono${side === "buy" ? " tokc" : ""}${loading && shown ? " dimq" : ""}`} aria-label="Quoted amount you receive">
                {quote ? <Roll value={formatTokenAmount(quote.output.amountUi, quote.output.decimals)} /> : waiting ? <span className="sk" style={{ width: 140, height: 30 }} /> : <span className="none">–</span>}
              </output>
              {side === "buy" ? picker : usdc}
            </div>
            <div className="leg-f">
              <span className="sub">
                {quote ? (
                  <>
                    ≈ <Roll className="mono" value={usd(quote.output.usd)} />
                  </>
                ) : (
                  "Quoted by Jupiter"
                )}
              </span>
            </div>
          </div>
        </div>

        <section className={`qt${loading && shown ? " dimq" : ""}`} aria-labelledby="qh" aria-busy={loading}>
          <h2 id="qh" className="sr">
            Quote
          </h2>
          <div className="qt-h" hidden={!quote && !waiting}>
            <QuoteLine quote={quote} tokenSymbol={tokenSymbol} />
            {shown && <Countdown remainingMs={remainingMs} totalMs={shown.deadline - shown.issuedAt} />}
          </div>
          {errorForCurrent && (
            <div className="qt-err">
              <Glyph name="warn" />
              <span role="alert">{errorForCurrent}</span>
              <button type="button" className="rt" onClick={retry} disabled={loading}>
                <Glyph name="retry" />
                Try again
              </button>
            </div>
          )}
          {!errorForCurrent && currentRequest === null && <p className="qt-note">Enter a valid size to get a quote.</p>}
          <QuoteDetails quote={quote} remainingMs={remainingMs} />
          <p className="sr" role="status" aria-live="polite">
            {loading
              ? "Getting a quote"
              : errorForCurrent
                ? errorForCurrent
                : shown
                  ? `Quote ready: pay ${usd(shown.quote.input.usd)}, price per share ${usd(shown.quote.effectivePricePerShareUsd)}`
                  : ""}
          </p>
        </section>

        {paperMode ? <PaperGo paper={paper} /> : <LiveGo live={live} sizeValid={sizeUsd !== null} eligibility={eligibility} />}
      </section>

      <aside className="tg-side" aria-label="Market context">
        <GapHero latest={current.latest} preIpo={preIpo} market={market} />
        <TradeContext token={current} />
        {tokens.length > 1 && <CompareHint rwaId={rwaId} mint={mint} side={side} sizeUsd={sizeUsd} />}
        <section className={`panel sign${liveReview ? " has-review" : ""}`} aria-labelledby="signH">
          <h2 id="signH">
            <Glyph name="shield" />
            {liveReview ? "What you will sign" : paperMode ? "Paper mode: nothing is signed" : "How a live trade works"}
          </h2>
          {liveReview ? (
            <>
              <p>From the Jupiter order. Match it in your wallet.</p>
              <div className="rc">
                <ReceiptList lines={live.lines} remainingMs={live.remainingMs} expired={live.expired} />
              </div>
            </>
          ) : (
            <SignSteps paper={paperMode} taker={live.taker} quoted={shown !== null} />
          )}
          {!paperMode && (
            <ul className="rules">
              <li>
                <Glyph name="check" />
                <span>
                  <b>Never signed for you.</b> You approve in your own wallet.
                </span>
              </li>
              <li>
                <Glyph name="check" />
                <span>
                  <b>Checked first.</b> Only USDC and this verified mint, from your wallet.
                </span>
              </li>
              <li>
                <Glyph name="check" />
                <span>
                  <b>Match the receipt.</b> If your wallet&apos;s simulation differs, reject.
                </span>
              </li>
              <li>
                <Glyph name="check" />
                <span>
                  <b>Expired quotes are never sent.</b>
                </span>
              </li>
            </ul>
          )}
        </section>
        {paperMode && <PaperLedger paper={paper} />}
      </aside>
    </div>
  );
}
