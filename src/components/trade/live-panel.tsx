"use client";

import { useWallet } from "@solana/wallet-adapter-react";
import { AlertTriangle, ExternalLink } from "lucide-react";
import { useRef, useState } from "react";
import { WalletButton } from "@/components/wallet/wallet-button";
import type { QuoteRequest, QuoteResponse, TradeSide } from "@/lib/trade/types";
import { cn } from "@/lib/utils";
import { quoteMatchesRequest, requestExecute, requestQuote } from "./api";
import { receiptLines } from "./receipt";
import { executeOutcome, formatCountdown, isUserRejection, localDeadline } from "./ticket-model";
import { decodeOrderTransaction, encodeSignedTransaction, transactionSignature } from "./tx";

const BUTTON_CLASS =
  "inline-flex h-10 w-full items-center justify-center rounded-lg px-4 text-sm font-medium transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background focus-visible:outline-none disabled:pointer-events-none disabled:opacity-50";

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

interface LivePanelProps {
  mint: string;
  side: TradeSide;
  sizeUsd: number | null;
  now: number;
  onClockSync: (now: number) => void;
}

function sameRequest(a: Required<QuoteRequest>, b: Required<QuoteRequest>): boolean {
  return a.mint === b.mint && a.side === b.side && a.sizeUsd === b.sizeUsd && a.taker === b.taker;
}

export function LivePanel({ mint, side, sizeUsd, now, onClockSync }: LivePanelProps) {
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

  if (!taker) {
    return (
      <div className="flex flex-col items-start gap-3 rounded-lg border border-dashed p-4">
        <p className="text-sm">Connect a Solana wallet to trade live.</p>
        <WalletButton />
        <MainnetWarning />
      </div>
    );
  }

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
      setExec(executeOutcome(result, localSignature));
    } finally {
      inFlight.current = false;
    }
  };

  const lines = review ? receiptLines(review.quote, review.request.taker) : [];

  return (
    <div className="flex flex-col gap-4">
      <button
        type="button"
        onClick={startReview}
        disabled={sizeUsd === null || reviewState.status === "loading" || pending || unresolved}
        aria-busy={reviewState.status === "loading"}
        className={cn(BUTTON_CLASS, review && !expired ? "border bg-card hover:bg-muted" : "bg-primary text-primary-foreground hover:bg-primary/85")}
      >
        {reviewState.status === "loading" ? "Preparing transaction" : review ? "Review again" : "Review transaction"}
      </button>

      <div aria-live="polite" className="flex flex-col gap-3">
        {reviewState.status === "error" && (
          <p role="alert" className="text-sm text-destructive">
            {reviewState.message}
          </p>
        )}
        {stale && <p className="text-sm text-muted-foreground">Your inputs or wallet changed. Review again before signing.</p>}
        {review && (
          <section aria-labelledby="receipt-heading" className="rounded-lg border bg-raised">
            <h3 id="receipt-heading" className="border-b px-4 py-2 text-xs font-medium tracking-wide text-muted-foreground uppercase">
              You are about to sign
            </h3>
            <dl className="num grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 px-4 py-3 text-xs">
              {lines.map((line) => (
                <div key={line.label} className="contents">
                  <dt className="text-muted-foreground">{line.label}</dt>
                  <dd className="min-w-0 text-right break-words">
                    <span className="text-foreground">{line.value}</span>
                    {line.detail && <span className="block text-muted-foreground">{line.detail}</span>}
                  </dd>
                </div>
              ))}
              <dt className="text-muted-foreground">Expires</dt>
              <dd className={cn("text-right", expired ? "text-destructive" : "text-foreground")}>
                {expired ? "Expired, review again" : `in ${formatCountdown(remainingMs)}`}
              </dd>
            </dl>
            <p className="border-t px-4 py-2 text-xs text-muted-foreground">
              Before you approve, check that your wallet&apos;s simulated balance changes match this receipt. If they differ, reject it. The
              final amount can differ within the route&apos;s slippage limit.
            </p>
          </section>
        )}
      </div>

      {review && (
        <button
          type="button"
          onClick={signAndSend}
          disabled={expired || pending}
          aria-busy={pending}
          className={cn(BUTTON_CLASS, "bg-primary text-primary-foreground hover:bg-primary/85")}
        >
          {exec.status === "signing" ? "Approve in your wallet" : exec.status === "sending" ? "Sending" : "Sign and send"}
        </button>
      )}

      <MainnetWarning />

      <div role="status" aria-live="polite" className="text-sm">
        {exec.status === "idle" && exec.note && <p className="text-muted-foreground">{exec.note}</p>}
        {exec.status === "signing" && <p className="text-muted-foreground">Waiting for approval in your wallet.</p>}
        {exec.status === "sending" && <p className="text-muted-foreground">Sending to Solana. This usually takes a few seconds.</p>}
        {exec.status === "success" && (
          <p className="flex flex-col gap-1">
            <span className="font-medium text-premium">Swap confirmed.</span>
            {exec.signature ? <SolscanLink signature={exec.signature} /> : <span className="text-muted-foreground">Check your wallet activity for the transaction.</span>}
          </p>
        )}
        {exec.status === "unknown" && (
          <div className="flex flex-col gap-2">
            <span className="font-medium text-destructive">Status unknown.</span>
            <span className="text-muted-foreground">{exec.message}</span>
            {exec.signature ? (
              <>
                <span className="num break-all text-xs text-muted-foreground">Signature {exec.signature}</span>
                <SolscanLink signature={exec.signature} />
              </>
            ) : (
              <span className="text-muted-foreground">Open your wallet activity to see whether it landed.</span>
            )}
            <button
              type="button"
              onClick={() => setExec({ status: "idle", note: null })}
              className={cn(BUTTON_CLASS, "border bg-card hover:bg-muted")}
            >
              I checked, review again
            </button>
          </div>
        )}
        {exec.status === "failed" && (
          <p className="flex flex-col gap-1">
            <span className="font-medium text-destructive">Swap failed.</span>
            <span className="text-muted-foreground">{exec.message}</span>
            {exec.signature && <SolscanLink signature={exec.signature} />}
          </p>
        )}
      </div>
    </div>
  );
}

function SolscanLink({ signature }: { signature: string }) {
  return (
    <a
      href={`https://solscan.io/tx/${encodeURIComponent(signature)}`}
      target="_blank"
      rel="noopener noreferrer"
      className="num inline-flex min-h-10 items-center gap-1.5 self-start rounded-sm text-primary underline-offset-4 hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
    >
      View {signature.slice(0, 8)}… on Solscan
      <ExternalLink aria-hidden className="size-3.5" />
    </a>
  );
}

function MainnetWarning() {
  return (
    <p className="flex items-start gap-2 text-xs text-muted-foreground">
      <AlertTriangle aria-hidden className="mt-px size-3.5 shrink-0 text-primary" />
      Real funds on Solana mainnet. Start small.
    </p>
  );
}
