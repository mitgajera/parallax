import { formatNyTime, formatPct, formatUsd, shortMint } from "@/lib/format";
import { DEFAULT_MAX_REFERENCE_AGE_MS } from "@/lib/pricing/gap";
import type { QuoteResponse, TradeLeg } from "@/lib/trade/types";
import { formatTokenAmount } from "./ticket-model";

export interface ReceiptLine {
  label: string;
  value: string;
  detail?: string;
}

export interface ReferenceComparison {
  text: string;
  tone: "premium" | "discount" | "drift" | "none";
}

export function legValue(leg: TradeLeg): string {
  return `${formatTokenAmount(leg.amountUi, leg.decimals)} ${leg.symbol}`;
}

export function referenceComparison(quote: QuoteResponse): ReferenceComparison {
  const { vsReferencePct, referenceObservedAt, referenceSessionOpen, observedAt } = quote;
  if (vsReferencePct === null || referenceObservedAt === null) return { text: "No reference price", tone: "none" };
  if (observedAt - referenceObservedAt > DEFAULT_MAX_REFERENCE_AGE_MS || referenceSessionOpen !== true) {
    return { text: `${formatPct(vsReferencePct)} vs last close at ${formatNyTime(referenceObservedAt)}, drift, not tradable`, tone: "drift" };
  }
  if (Math.abs(vsReferencePct) < 0.005) return { text: "At the real price", tone: "premium" };
  return vsReferencePct > 0
    ? { text: `${formatPct(vsReferencePct)} above real`, tone: "premium" }
    : { text: `${formatPct(vsReferencePct)} below real`, tone: "discount" };
}

export function receiptLines(quote: QuoteResponse, wallet: string): ReceiptLine[] {
  const order = quote.order;
  const lines: ReceiptLine[] = [
    { label: "From wallet", value: shortMint(wallet) },
    { label: "You pay", value: legValue(quote.input), detail: `mint ${shortMint(quote.input.mint)} · ${formatUsd(quote.input.usd)}` },
    { label: "You receive (quoted)", value: legValue(quote.output), detail: `mint ${shortMint(quote.output.mint)} · ${formatUsd(quote.output.usd)}` },
  ];
  if (quote.minOutput) {
    lines.push({ label: "You receive at least", value: legValue(quote.minOutput), detail: "after maximum slippage" });
  }
  lines.push(
    { label: "Price per share", value: formatUsd(quote.effectivePricePerShareUsd), detail: referenceComparison(quote).text },
    { label: "Router", value: quote.router || "n/a" },
    { label: "Fee", value: `${formatBps(quote.feeBps)} bps` },
    { label: "Request", value: order ? shortMint(order.requestId) : "none" },
    { label: "Network", value: "Solana mainnet" },
  );
  return lines;
}

export function formatBps(bps: number): string {
  return Number.isInteger(bps) ? String(bps) : bps.toFixed(1);
}
