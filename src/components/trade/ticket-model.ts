import { TRADE_MAX_USD, TRADE_MIN_USD, type TradeSide } from "@/lib/trade/types";

export const PREVIEW_DEBOUNCE_MS = 500;
export const MIN_AUTO_REFRESH_MS = 10_000;

export type SizeParse = { ok: true; value: number } | { ok: false; error: string };

const DECIMAL_PATTERN = /^\d+(\.\d{0,2})?$/;

export function parseSizeInput(raw: string): SizeParse {
  const cleaned = raw.trim().replace(/^\$/, "").replaceAll(",", "");
  if (cleaned === "") return { ok: false, error: "Enter a size in USD." };
  if (!DECIMAL_PATTERN.test(cleaned)) return { ok: false, error: "Use a plain number with at most 2 decimals, like 250 or 99.50." };
  const value = Number(cleaned);
  if (!Number.isFinite(value)) return { ok: false, error: "Enter a size in USD." };
  if (value < TRADE_MIN_USD) return { ok: false, error: `Minimum size is $${TRADE_MIN_USD}.` };
  if (value > TRADE_MAX_USD) return { ok: false, error: `Maximum size is $${TRADE_MAX_USD.toLocaleString("en-US")}.` };
  return { ok: true, value };
}

export interface TicketDefaults {
  side: TradeSide;
  sizeInput: string;
}

export const DEFAULT_SIZE_USD = 100;

function firstValue(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

export function parseTicketParams(params: Record<string, string | string[] | undefined>): TicketDefaults {
  const side = firstValue(params.side) === "sell" ? "sell" : "buy";
  const size = firstValue(params.size)?.trim();
  if (size === undefined || !DECIMAL_PATTERN.test(size)) return { side, sizeInput: String(DEFAULT_SIZE_USD) };
  const value = Number(size);
  if (!Number.isFinite(value)) return { side, sizeInput: String(DEFAULT_SIZE_USD) };
  return { side, sizeInput: String(Math.min(TRADE_MAX_USD, Math.max(TRADE_MIN_USD, value))) };
}

const REGION_MESSAGE = "Live trading is not available in your region. Paper mode still works.";

export function quoteErrorMessage(status: number, serverMessage: string | null): string {
  switch (status) {
    case 400:
      return serverMessage ? `The request was rejected: ${serverMessage}` : "The request was rejected. Check the size and try again.";
    case 404:
      return "This token is not in the verified registry.";
    case 422:
      return serverMessage ?? "No route right now for this token at this size. Liquidity may be thin; try a smaller size.";
    case 429:
      return "Too many quote requests. Wait a few seconds, then try again.";
    case 451:
      return REGION_MESSAGE;
    case 502:
    case 503:
    case 504:
      return "The quote provider did not respond. This is usually brief.";
    default:
      return "Could not get a quote. Try again.";
  }
}

export function executeErrorMessage(status: number, serverMessage: string | null): string {
  if (status === 429) return "Too many requests. Wait a few seconds, then review again.";
  if (status === 451) return REGION_MESSAGE;
  if (status >= 500) return "The swap service did not respond. Your transaction may not have been sent; check your wallet before retrying.";
  return serverMessage ? `The swap was rejected: ${serverMessage}` : "The swap was rejected. Review again.";
}

export function parseServerDate(header: string | null): number | null {
  if (!header) return null;
  const parsed = Date.parse(header);
  return Number.isFinite(parsed) ? parsed : null;
}

export function localDeadline(input: { expiresAt: number; observedAt: number; serverNow: number | null; receivedAt: number }): number {
  const { expiresAt, observedAt, serverNow, receivedAt } = input;
  const serverClock = serverNow !== null && serverNow >= observedAt ? serverNow : observedAt;
  return receivedAt + Math.max(0, expiresAt - serverClock);
}

export function formatCountdown(ms: number): string {
  const seconds = Math.max(0, Math.ceil(ms / 1000));
  const minutes = Math.floor(seconds / 60);
  return `${minutes}:${String(seconds % 60).padStart(2, "0")}`;
}

export function nextRefreshDelay(deadline: number, now: number): number {
  return Math.max(MIN_AUTO_REFRESH_MS, deadline - now);
}

const REJECTION_PATTERN =
  /user (rejected|denied|declined|cancell?ed)|rejected the request|(rejected|denied|declined|cancell?ed) by (the )?user|transaction cancell?ed|approval denied/i;

export function isUserRejection(error: unknown, depth = 0): boolean {
  if (depth > 3 || error === null || typeof error !== "object") return false;
  const candidate = error as { code?: unknown; name?: unknown; message?: unknown; error?: unknown; cause?: unknown };
  if (candidate.code === 4001 || candidate.name === "UserRejectedRequestError") return true;
  if (typeof candidate.message === "string" && REJECTION_PATTERN.test(candidate.message)) return true;
  return isUserRejection(candidate.error, depth + 1) || isUserRejection(candidate.cause, depth + 1);
}

export function formatTokenAmount(amount: number, decimals: number): string {
  if (!Number.isFinite(amount)) return "n/a";
  const abs = Math.abs(amount);
  const maxDigits = abs >= 1000 ? 2 : abs >= 1 ? 4 : Math.min(Math.max(decimals, 0), 8);
  return amount.toLocaleString("en-US", { minimumFractionDigits: 0, maximumFractionDigits: Math.min(maxDigits, Math.max(decimals, 0)) });
}

export type ExecuteOutcome =
  | { status: "success"; signature: string | null }
  | { status: "failed"; message: string; signature: string | null }
  | { status: "unknown"; message: string; signature: string | null };

export type ExecuteResult =
  | { ok: true; data: { status: "Success" | "Failed"; signature: string | null; error: string | null } }
  | { ok: false; status: number; message: string };

export function executeOutcome(result: ExecuteResult, localSignature: string | null): ExecuteOutcome {
  if (!result.ok) {
    return result.status === 0 || result.status >= 500
      ? { status: "unknown", message: "We could not confirm whether the swap was sent. Check the transaction before trying again.", signature: localSignature }
      : { status: "failed", message: result.message, signature: null };
  }
  const signature = result.data.signature || localSignature;
  if (result.data.status === "Success") return { status: "success", signature };
  return { status: "failed", message: result.data.error ?? "The swap failed onchain.", signature };
}
