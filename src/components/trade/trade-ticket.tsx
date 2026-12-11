"use client";

import { useRouter } from "next/navigation";
import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { compactUsd, usd } from "@/components/app/fmt";
import { IssuerLogo } from "@/components/app/logo";
import { usePageShortcuts } from "@/components/app/page-keys";
import { Roll } from "@/components/app/roll";
import { toast } from "@/components/app/toast";
import { Glyph } from "@/components/asset/glyphs";
import { LADDER_SIZES_USD, TRADE_MAX_USD, TRADE_MIN_USD, type QuoteRequest, type QuoteResponse, type TradeSide } from "@/lib/trade/types";
import type { Eligibility } from "@/lib/geo";
import { quoteMatchesRequest, requestQuote } from "./api";
import { CompareHint } from "./compare-hint";
import { LiveGo, PendingReceipt, ReceiptList, useLiveTrade } from "./live-panel";
import { PaperGo, PaperLedger, usePaper } from "./paper-panel";
import { QuoteComparison, QuoteGrid } from "./quote-summary";
import { formatTokenAmount, localDeadline, nextRefreshDelay, parseSizeInput, PREVIEW_DEBOUNCE_MS, type TicketDefaults } from "./ticket-model";
import { TokenPicker } from "./token-picker";
import { TradeContext } from "./trade-context";
import type { TradeToken } from "./trade-data";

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
  tokens: TradeToken[];
  current: TradeToken;
  assetName: string;
  preIpo: boolean;
  rwaId: string;
  eligibility: Eligibility;
}

function sameRequest(a: QuoteRequest, b: QuoteRequest): boolean {
  return a.mint === b.mint && a.side === b.side && a.sizeUsd === b.sizeUsd;
}

const SHORTCUTS = [
  ["B", "Buy side"],
  ["S", "Sell side"],
] as const;

export function TradeTicket({ mint, tokenSymbol, defaults, tokens, current, assetName, preIpo, rwaId, eligibility }: TradeTicketProps) {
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
  const legs = [
    { symbol: "USDC", coin: <span className="coin" aria-hidden="true">$</span>, tok: false },
    { symbol: tokenSymbol, coin: <IssuerLogo name={current.issuerName} size={24} />, tok: true },
  ];
  if (side === "sell") legs.reverse();

  return (
    <div className="grid2">
      <section className={`panel tkt${paperMode ? " paper" : ""}`} aria-label="Trade ticket">
        <div className="fl">
          <span className="lb" id="pickLbl">
            Token<em>Verified mints</em>
          </span>
          <TokenPicker tokens={tokens} current={current} assetName={assetName} preIpo={preIpo} onPick={pick} />
        </div>

        <div className="row2">
          <div className="fl">
            <span className="lb" id="sideLbl">
              Side
            </span>
            <div className="seg" ref={seg} role="group" aria-labelledby="sideLbl">
              <span className="ind" ref={ind} />
              {(["buy", "sell"] as const).map((option) => (
                <button key={option} type="button" aria-pressed={side === option} onClick={() => setSide(option)}>
                  {option === "buy" ? "Buy" : "Sell"} <span className="mono">{tokenSymbol}</span>
                </button>
              ))}
            </div>
          </div>
          <div className="fl">
            <span className="lb" id="modeLbl">
              Mode
            </span>
            <button type="button" className="tog" aria-pressed={paperMode} aria-describedby="modeHelp" onClick={togglePaper} disabled={live.pending}>
              <span className="sw" />
              Paper trade
            </button>
          </div>
        </div>

        <div className="fl">
          <label htmlFor={sizeId}>
            Size<em>{side === "buy" ? "You pay USDC" : "You receive USDC"}</em>
          </label>
          <div className={`amt${showSizeError ? " bad" : ""}`} onClick={(event) => event.target !== sizeRef.current && sizeRef.current?.focus()}>
            <span aria-hidden="true">$</span>
            <input
              ref={sizeRef}
              id={sizeId}
              type="text"
              inputMode="decimal"
              autoComplete="off"
              spellCheck={false}
              value={sizeInput}
              onChange={(event) => setSizeInput(event.target.value)}
              onBlur={() => setSizeTouched(true)}
              aria-invalid={showSizeError}
              aria-describedby={showSizeError ? sizeErrorId : sizeHelpId}
            />
            <em aria-hidden="true">USDC</em>
          </div>
          {showSizeError && !parsedSize.ok ? (
            <p className="err" id={sizeErrorId} role="alert">
              {parsedSize.error}
            </p>
          ) : (
            <p className="help" id={sizeHelpId}>
              {usd(TRADE_MIN_USD).replace(".00", "")} to {compactUsd(TRADE_MAX_USD)}
            </p>
          )}
          <div className="chips" role="group" aria-label="Quick sizes">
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

        <div className="route" aria-label="Swap route">
          <div className="leg2">
            {legs[0].coin}
            <span>
              <small>You pay</small>
              <b className={legs[0].tok ? "tokc" : undefined}>
                {sizeUsd !== null && <Roll value={usd(sizeUsd)} />}
                {sizeUsd !== null && side === "sell" && <span className="say tbd2">of</span>}
                {legs[0].symbol}
              </b>
            </span>
          </div>
          <button
            type="button"
            className={`swap${flipped ? " spin" : ""}`}
            aria-label={`Switch to ${side === "buy" ? "sell" : "buy"}`}
            onClick={() => {
              setSide(side === "buy" ? "sell" : "buy");
              setFlipped((value) => !value);
            }}
          >
            <Glyph name="swap" />
          </button>
          <div className="leg2">
            {legs[1].coin}
            <span>
              <small>You receive</small>
              <b className={legs[1].tok ? "tokc" : undefined}>
                {shown ? (
                  <>
                    <Roll value={formatTokenAmount(shown.quote.output.amountUi, shown.quote.output.decimals)} /> {legs[1].symbol}
                    <span className="tbd2">· quoted</span>
                  </>
                ) : (
                  <>
                    {legs[1].symbol}
                    <span className="tbd2">· quoted</span>
                  </>
                )}
              </b>
            </span>
          </div>
        </div>

        <section className="q" aria-labelledby="qh" aria-busy={loading}>
          <div className="q-h">
            <h2 id="qh">Live preview</h2>
            <span className="stt" aria-hidden>
              {(loading || (currentRequest !== null && !shown && !errorForCurrent)) && <i />}
              <span className="say">{stateLabel}</span>
            </span>
          </div>
          <div className={loading && shown ? "q-dim" : undefined}>
            <QuoteGrid quote={shown?.quote ?? null} remainingMs={remainingMs} />
          </div>
          <div className="q-m">
            {errorForCurrent ? (
              <>
                <Glyph name="warn" />
                <span className="down" role="alert">
                  {errorForCurrent}
                </span>
                <button type="button" className="rt" onClick={retry} disabled={loading}>
                  <Glyph name="retry" />
                  Try again
                </button>
              </>
            ) : shown ? (
              <QuoteComparison quote={shown.quote} />
            ) : (
              <>
                <Glyph name="info" />
                <span>{currentRequest === null ? "Enter a valid size" : "Getting a quote from Jupiter"}</span>
              </>
            )}
          </div>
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

        {tokens.length > 1 && <CompareHint rwaId={rwaId} mint={mint} side={side} sizeUsd={sizeUsd} />}

        {paperMode ? <PaperGo paper={paper} /> : <LiveGo live={live} sizeValid={sizeUsd !== null} eligibility={eligibility} />}

        <PaperLedger paper={paper} shown={paperMode} />
      </section>

      <div className="side2">
        <TradeContext token={current} />
        <section className={`panel cx2 sign${liveReview ? " has-review" : ""}`} aria-labelledby="signH">
          <h2 id="signH">
            <Glyph name="shield" />
            What you will sign
          </h2>
          <p>{paperMode ? "Paper mode: nothing is signed" : liveReview ? "From the Jupiter order. Match it in your wallet." : "Filled from the Jupiter order on review"}</p>
          <div className="rc">
            {liveReview ? (
              <ReceiptList lines={live.lines} remainingMs={live.remainingMs} expired={live.expired} />
            ) : (
              <PendingReceipt side={side} tokenSymbol={tokenSymbol} taker={live.taker} paper={paperMode} />
            )}
          </div>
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
        </section>
      </div>
    </div>
  );
}
