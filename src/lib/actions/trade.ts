import { VersionedTransaction } from "@solana/web3.js";
import type { DriftReason, TokenListing } from "@/lib/domain/types";
import type { AssetSummary } from "@/lib/queries/asset";
import { nyStamp } from "@/lib/share/content";
import { isWalletAddress } from "@/lib/trade/validate";
import { TRADE_MAX_USD, TRADE_MIN_USD, type QuoteResponse, type TradeSide } from "@/lib/trade/types";
import { verdictView } from "@/lib/verdict";
import { tradeActionPath } from "./links";
import type { ActionGetResponse, LinkedAction } from "./spec";

export const BUY_PRESETS_USD = [25, 100] as const;

const AMOUNT = /^\d{1,9}(\.\d{1,2})?$/;

export type Parsed<T> = { ok: true; value: T } | { ok: false; message: string };

export function parseTradeQuery(params: URLSearchParams): Parsed<{ side: TradeSide; amountUsd: number }> {
  const side = params.get("side") ?? "buy";
  if (side !== "buy" && side !== "sell") return { ok: false, message: "side must be buy or sell" };
  const raw = params.get("amount")?.trim() ?? "";
  if (!AMOUNT.test(raw)) return { ok: false, message: "Enter a USD amount with at most 2 decimals" };
  const amountUsd = Number(raw);
  if (!(amountUsd >= TRADE_MIN_USD && amountUsd <= TRADE_MAX_USD)) {
    return { ok: false, message: `Amount must be between $${TRADE_MIN_USD} and $${TRADE_MAX_USD.toLocaleString("en-US")}` };
  }
  return { ok: true, value: { side, amountUsd } };
}

export function parseAccount(body: unknown): Parsed<string> {
  const account = typeof body === "object" && body !== null ? (body as { account?: unknown }).account : undefined;
  if (typeof account !== "string" || !isWalletAddress(account)) return { ok: false, message: "account must be a valid Solana wallet address" };
  return { ok: true, value: account };
}

export interface ActionListing {
  asset: AssetSummary;
  token: TokenListing;
}

export function findListing(registry: readonly { rwaId: string; name: string; ticker: string; assetClass: AssetSummary["assetClass"]; referenceSymbol: string | null; tokens: TokenListing[] }[], mint: string): ActionListing | null {
  for (const { tokens, ...asset } of registry) {
    const token = tokens.find((candidate) => candidate.mint === mint);
    if (token) return { asset, token };
  }
  return null;
}

export interface GapSnapshot {
  observedAt: number;
  gapPct: number | null;
  verdict: "premium" | "drift" | null;
  driftReason: DriftReason | null;
}

export function signedPct(value: number): string {
  const rounded = Number(value.toFixed(2));
  return `${rounded > 0 ? "+" : rounded < 0 ? "−" : ""}${Math.abs(rounded).toFixed(2)}%`;
}

export interface TradeActionInput extends ActionListing {
  baseUrl: string;
  latest: GapSnapshot | null;
  listedAs: string | null;
  restrictedMessage: string | null;
}

export function buildTradeAction(input: TradeActionInput): ActionGetResponse {
  const { asset, token, latest, baseUrl } = input;
  const symbol = token.symbol;
  const real = asset.referenceSymbol ?? asset.ticker;
  const view = verdictView({
    gapPct: latest?.gapPct ?? null,
    verdict: latest?.verdict ?? null,
    driftReason: latest?.driftReason ?? null,
    referenceSymbol: asset.referenceSymbol,
    listedAs: input.listedAs,
  });
  const gap = latest && latest.gapPct !== null && latest.verdict !== null && !input.listedAs && latest.driftReason !== "implausible_gap" ? latest.gapPct : null;
  const tag = gap === null || view.tradable ? "" : ` (${view.label.toLowerCase()})`;

  let title: string;
  let summary: string;
  if (gap === null) {
    title = `Buy ${symbol} · ${asset.name} on Solana`;
    summary = `${view.detail} Not tradable as a gap.`;
  } else if (view.tradable) {
    title = `Buy ${symbol} · token ${signedPct(gap)} vs real`;
    const side = Math.abs(gap) < 0.1 ? "at the real price" : `${Math.abs(gap).toFixed(2)}% ${gap < 0 ? "below" : "above"} real ${real}`;
    summary = `Live: ${symbol} trades ${side}. Market open, gap is tradable.`;
  } else {
    title = `Buy ${symbol} · ${view.label.toLowerCase()} ${signedPct(gap)} vs real`;
    summary = `${view.label}: token ${signedPct(gap)} vs real ${real}. ${view.detail} Buying works, but this is not a tradable gap.`;
  }
  const stamp = latest ? ` As of ${nyStamp(latest.observedAt)}.` : "";
  const description = `${summary}${stamp} ${token.issuerName} token, paid in USDC via Jupiter. Your wallet signs. Data by CoinGecko.`;

  const href = (side: TradeSide, amount: string) => `${baseUrl}${tradeActionPath(token.mint)}?side=${side}&amount=${amount}`;
  const amountParameter = (label: string) => ({ type: "number" as const, name: "amount", label, required: true, min: TRADE_MIN_USD, max: TRADE_MAX_USD });
  const actions: LinkedAction[] = [
    ...BUY_PRESETS_USD.map((usd): LinkedAction => ({ type: "transaction", label: `Buy $${usd}${tag}`, href: href("buy", String(usd)) })),
    { type: "transaction", label: `Buy${tag}`, href: href("buy", "{amount}"), parameters: [amountParameter("USDC amount")] },
    { type: "transaction", label: `Sell${tag}`, href: href("sell", "{amount}"), parameters: [amountParameter("USD value to sell")] },
  ];

  const response: ActionGetResponse = {
    type: "action",
    icon: `${baseUrl}${tradeActionPath(token.mint)}/icon`,
    title,
    description,
    label: `Buy ${symbol}${tag}`,
    links: { actions },
  };
  if (input.restrictedMessage) {
    response.disabled = true;
    response.error = { message: input.restrictedMessage };
  }
  return response;
}

export function restrictedMessage(country: string): string {
  return `Tokenized stocks are not available in your region (${country}).`;
}

export function walletOnlySigner(base64: string, account: string): boolean {
  try {
    const tx = VersionedTransaction.deserialize(Buffer.from(base64, "base64"));
    return tx.message.header.numRequiredSignatures === 1 && tx.message.staticAccountKeys[0]?.toBase58() === account;
  } catch {
    return false;
  }
}

function amount(value: number): string {
  return value.toLocaleString("en-US", { maximumSignificantDigits: 6 });
}

export function transactionMessage(quote: QuoteResponse): string {
  const min = quote.minOutput ? ` (at least ${amount(quote.minOutput.amountUi)} ${quote.minOutput.symbol})` : "";
  const parts = [`Swap ${amount(quote.input.amountUi)} ${quote.input.symbol} for about ${amount(quote.output.amountUi)} ${quote.output.symbol}${min} via Jupiter.`];
  if (quote.vsReferencePct !== null) parts.push(`Fill ${signedPct(quote.vsReferencePct)} vs real.`);
  if (quote.referenceSessionOpen !== true) parts.push("Market not open: this is drift, not a tradable gap.");
  const seconds = Math.round((quote.expiresAt - quote.observedAt) / 1000);
  if (seconds > 0) parts.push(`Quote valid about ${seconds} seconds.`);
  return parts.join(" ");
}
