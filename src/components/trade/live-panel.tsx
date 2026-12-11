"use client";

import { useWallet } from "@solana/wallet-adapter-react";
import { Fragment, type ReactNode, useRef, useState } from "react";
import { Roll } from "@/components/app/roll";
import { Glyph } from "@/components/asset/glyphs";
import { openWallet } from "@/components/app/stores";
import { shortMint } from "@/lib/format";
import type { Eligibility } from "@/lib/geo";
import { recordLiveTrade } from "@/lib/journal/journal";
import type { QuoteRequest, QuoteResponse, TradeSide } from "@/lib/trade/types";
import { quoteMatchesRequest, requestExecute, requestQuote } from "./api";
import { type ReceiptLine, receiptLines } from "./receipt";
import { EligibilityConfirm, RegionNotice, useEligibilityConfirmed } from "./eligibility";
import { journalEntry } from "./journal-entry";
import { executeOutcome, formatCountdown, isUserRejection, localDeadline } from "./ticket-model";
import { decodeOrderTransaction, encodeSignedTransaction, transactionSignature } from "./tx";

interface Review {
  request: Required<QuoteRequest>;
  quote: QuoteResponse;
  deadline: number;
}

type ReviewState = { status: "idle" } | { status: "loading" } | { status: "ready"; review: Review } | { status: "error"; message: string };

type ExecState =
  | { status: "idle"; note: string | null }
  | { status: "signing" }
  | { status: "sending" }
  | { status: "success"; signature: string | null }
  | { status: "failed"; message: string; signature: string | null }
  | { status: "unknown"; message: string; signature: string | null };

interface LiveTradeInput {
  mint: string;
  side: TradeSide;
  sizeUsd: number | null;
  now: number;
  onClockSync: (now: number) => void;
}

function sameRequest(a: Required<QuoteRequest>, b: Required<QuoteRequest>): boolean {
  return a.mint === b.mint && a.side === b.side && a.sizeUsd === b.sizeUsd && a.taker === b.taker;
}

export type LiveTrade = ReturnType<typeof useLiveTrade>;

export function useLiveTrade({ mint, side, sizeUsd, now, onClockSync }: LiveTradeInput) {
  const { publicKey, connected, signTransaction } = useWallet();
  const [reviewState, setReviewState] = useState<ReviewState>({ status: "idle" });
  const [exec, setExec] = useState<ExecState>({ status: "idle", note: null });
  const inFlight = useRef(false);

  const taker = connected && publicKey ? publicKey.toBase58() : null;
  const pending = exec.status === "signing" || exec.status === "sending";
  const unresolved = exec.status === "unknown";
  const currentRequest: Required<QuoteRequest> | null = taker && sizeUsd !== null ? { mint, side, sizeUsd, taker } : null;
  const review =
    reviewState.status === "ready" && currentRequest && sameRequest(reviewState.review.request, currentRequest) ? reviewState.review : null;
  const stale = reviewState.status === "ready" && review === null;
  const remainingMs = review ? review.deadline - now : 0;
  const expired = review !== null && remainingMs <= 0;

  const startReview = async () => {
    if (!currentRequest || inFlight.current || unresolved) return;
    const request = currentRequest;
    setReviewState({ status: "loading" });
    setExec({ status: "idle", note: null });
    const result = await requestQuote(request);
    const receivedAt = Date.now();
    if (!result.ok) {
      setReviewState({ status: "error", message: result.message });
      return;
    }
    if (!quoteMatchesRequest(result.data, request)) {
      setReviewState({ status: "error", message: "The quote did not match your request. Nothing to sign. Review again." });
      return;
    }
    onClockSync(receivedAt);
    setReviewState({
      status: "ready",
      review: {
        request,
        quote: result.data,
        deadline: localDeadline({ expiresAt: result.data.expiresAt, observedAt: result.data.observedAt, serverNow: result.serverNow, receivedAt }),
      },
    });
  };

  const signAndSend = async () => {
    if (!review || !review.quote.order || inFlight.current) return;
    if (Date.now() >= review.deadline) {
      setReviewState({ status: "error", message: "The quote expired. Review again for a fresh one." });
      return;
    }
    if (!signTransaction) {
      setExec({ status: "failed", message: "This wallet cannot sign transactions here. Try another wallet.", signature: null });
      return;
    }
    const decoded = decodeOrderTransaction(review.quote.order.transaction, review.request.taker, {
      inputMint: review.quote.input.mint,
      outputMint: review.quote.output.mint,
    });
    if (!decoded.ok) {
      setExec({ status: "failed", message: decoded.error, signature: null });
      setReviewState({ status: "idle" });
      return;
    }

    inFlight.current = true;
    try {
      setExec({ status: "signing" });
      let signed;
      try {
        signed = await signTransaction(decoded.transaction);
      } catch (error) {
        setExec(
          isUserRejection(error)
            ? { status: "idle", note: "You cancelled in your wallet. Nothing was sent." }
            : { status: "failed", message: "The wallet could not sign this transaction. Nothing was sent.", signature: null },
        );
        return;
      }
      if (Date.now() >= review.deadline) {
        setExec({ status: "idle", note: "The quote expired while waiting for your signature. Nothing was sent." });
        setReviewState({ status: "error", message: "The quote expired. Review again for a fresh one." });
        return;
      }
      setExec({ status: "sending" });
      const localSignature = transactionSignature(signed);
      const result = await requestExecute(review.quote.order.requestId, encodeSignedTransaction(signed));
      setReviewState({ status: "idle" });
      const outcome = executeOutcome(result, localSignature);
      setExec(outcome);
      if (outcome.status === "success" && outcome.signature) {
        recordLiveTrade(journalEntry(review.quote, review.request.taker, outcome.signature, Date.now(), result.ok ? result.data : null));
      }
    } finally {
      inFlight.current = false;
    }
  };

  const reset = () => {
    if (inFlight.current) return;
    setReviewState({ status: "idle" });
    setExec({ status: "idle", note: null });
  };

  const lines = review ? receiptLines(review.quote, review.request.taker) : [];

  return {
    taker,
    reviewState,
    review,
    stale,
    expired,
    remainingMs,
    exec,
    pending,
    unresolved,
    lines,
    startReview,
    signAndSend,
    reset,
    clearUnknown: () => setExec({ status: "idle", note: null }),
  };
}

export const openWalletConnect = openWallet;

export function LiveGo({ live, sizeValid, eligibility }: { live: LiveTrade; sizeValid: boolean; eligibility: Eligibility }) {
  const { taker, reviewState, review, stale, expired, remainingMs, exec, pending, unresolved, lines } = live;
  const confirmed = useEligibilityConfirmed();

  if (eligibility.status === "restricted") {
    return (
      <div className="go">
        <button type="button" className="btn pri" disabled aria-describedby="modeHelp">
          <Glyph name="shield" />
          Sign and send
        </button>
        <RegionNotice eligibility={eligibility} id="modeHelp" />
      </div>
    );
  }

  if (!taker) {
    return (
      <div className="go">
        <button type="button" className="btn pri" onClick={openWalletConnect} aria-describedby="modeHelp">
          <Glyph name="wallet" />
          Connect wallet to trade
        </button>
        <p className="warn" id="modeHelp">
          <Glyph name="warn" />
          Real funds on Solana mainnet. Start small.
        </p>
      </div>
    );
  }

  const loading = reviewState.status === "loading";
  return (
    <div className="go">
      {!confirmed && <EligibilityConfirm />}
      <button
        type="button"
        className={review && !expired ? "btn" : "btn pri"}
        onClick={live.startReview}
        disabled={!confirmed || !sizeValid || loading || pending || unresolved}
        aria-busy={loading}
      >
        {loading ? "Preparing transaction" : review ? "Review again" : "Review transaction"}
      </button>
      <div aria-live="polite" className="go-msg">
        {reviewState.status === "error" && (
          <p role="alert" className="err">
            {reviewState.message}
          </p>
        )}
        {stale && <p className="help">Your inputs or wallet changed. Review again before signing.</p>}
      </div>
      {review && (
        <>
          <div className="rc rc-inline">
            <ReceiptList lines={lines} remainingMs={remainingMs} expired={expired} />
          </div>
          <button type="button" className="btn pri" onClick={live.signAndSend} disabled={!confirmed || expired || pending} aria-busy={pending}>
            <Glyph name="shield" />
            {exec.status === "signing" ? "Approve in your wallet" : exec.status === "sending" ? "Sending" : "Sign and send"}
          </button>
          <p className="help">Check that your wallet&apos;s simulated balance changes match the receipt. If they differ, reject it.</p>
        </>
      )}
      <p className="warn">
        <Glyph name="warn" />
        Real funds on Solana mainnet. Start small.
      </p>
      <div role="status" aria-live="polite" className="exec">
        {exec.status === "idle" && exec.note && <p className="help">{exec.note}</p>}
        {exec.status === "signing" && <p className="help">Waiting for approval in your wallet.</p>}
        {exec.status === "sending" && <p className="help">Sending to Solana. This usually takes a few seconds.</p>}
        {exec.status === "success" && (
          <div className="res ok">
            <b>Swap confirmed.</b>
            {exec.signature ? <SolscanLink signature={exec.signature} /> : <span>Check your wallet activity for the transaction.</span>}
          </div>
        )}
        {exec.status === "unknown" && (
          <div className="res bad">
            <b>Status unknown.</b>
            <span>{exec.message}</span>
            {exec.signature ? (
              <>
                <span className="mono sig">Signature {exec.signature}</span>
                <SolscanLink signature={exec.signature} />
              </>
            ) : (
              <span>Open your wallet activity to see whether it landed.</span>
            )}
            <button type="button" className="btn" onClick={live.clearUnknown}>
              I checked, review again
            </button>
          </div>
        )}
        {exec.status === "failed" && (
          <div className="res bad">
            <b>Swap failed.</b>
            <span>{exec.message}</span>
            {exec.signature && <SolscanLink signature={exec.signature} />}
          </div>
        )}
      </div>
    </div>
  );
}

function SolscanLink({ signature }: { signature: string }) {
  return (
    <a className="lnk mono" href={`https://solscan.io/tx/${encodeURIComponent(signature)}`} target="_blank" rel="noopener noreferrer">
      View {signature.slice(0, 8)}… on Solscan
      <Glyph name="ext" />
    </a>
  );
}

const shown = (value: string) => (value === "n/a" ? "–" : value);

export function ReceiptList({ lines, remainingMs, expired }: { lines: ReceiptLine[]; remainingMs: number; expired: boolean }) {
  return (
    <dl className="kv">
      {lines.map((line) => (
        <Fragment key={line.label}>
          <dt>{line.label}</dt>
          <dd>
            {shown(line.value)}
            {line.detail && <small className="say">{line.detail}</small>}
          </dd>
        </Fragment>
      ))}
      <dt>Expires</dt>
      <dd className={expired ? "down" : undefined}>{expired ? <span className="say">Expired, review again</span> : <>in <Roll value={formatCountdown(remainingMs)} /></>}</dd>
    </dl>
  );
}

export function PendingReceipt({ side, tokenSymbol, taker, paper }: { side: TradeSide; tokenSymbol: string; taker: string | null; paper: boolean }) {
  const later = <span className="tbd">after review</span>;
  const mainnet = <span className="say">Solana mainnet</span>;
  const pay = side === "buy" ? "USDC" : tokenSymbol;
  const get = side === "buy" ? tokenSymbol : "USDC";
  const rows: [string, ReactNode][] = [
    ["From wallet", paper ? <span className="tbd">none, paper mode</span> : taker ? shortMint(taker) : <span className="tbd">connect a wallet</span>],
    ["You pay", <>{pay}<small className="say">amount after review</small></>],
    ["You receive (quoted)", <>{get}<small className="say">amount after review</small></>],
    ["You receive at least", <>{later}<small className="say">after max slippage</small></>],
    ["Price per share", later],
    ["Router", later],
    ["Fee", later],
    ["Request", later],
    ["Network", mainnet],
    ["Expires", later],
  ];
  return (
    <dl className="kv">
      {rows.map(([label, value]) => (
        <Fragment key={label}>
          <dt>{label}</dt>
          <dd>{value}</dd>
        </Fragment>
      ))}
    </dl>
  );
}
