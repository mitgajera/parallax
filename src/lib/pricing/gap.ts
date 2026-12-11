import type { DriftReason, GapVerdict, ReferenceQuote, SessionState } from "@/lib/domain/types";

export const DEFAULT_MAX_REFERENCE_AGE_MS = 10 * 60 * 1000;
export const DEFAULT_MAX_FOREIGN_REFERENCE_AGE_MS = 4 * 24 * 60 * 60 * 1000;
export const DEFAULT_MAX_TOKEN_AGE_MS = 10 * 60 * 1000;
export const MAX_CLOCK_SKEW_MS = 60 * 1000;
export const MAX_SESSION_AGE_MS = 60 * 1000;
export const MAX_PLAUSIBLE_GAP_PCT = 25;

export interface ClassifyGapInput {
  tokenPricePerShareUsd: number;
  tokenObservedAt: number;
  reference: ReferenceQuote;
  session: SessionState;
  now: number;
  maxReferenceAgeMs?: number;
  maxTokenAgeMs?: number;
}

function assertPositivePrice(name: string, value: number): void {
  if (!Number.isFinite(value) || value <= 0) throw new RangeError(`Invalid ${name}: ${value}`);
}

function assertFinite(name: string, value: number): void {
  if (!Number.isFinite(value)) throw new RangeError(`Invalid ${name}: ${value}`);
}

function assertMaxAge(name: string, value: number): void {
  if (!Number.isFinite(value) || value < 0) throw new RangeError(`Invalid ${name}: ${value}`);
}

function isFresh(now: number, observedAt: number, maxAgeMs: number): boolean {
  const age = now - observedAt;
  return age >= -MAX_CLOCK_SKEW_MS && age <= maxAgeMs;
}

function driftReason(
  session: SessionState,
  now: number,
  tokenFresh: boolean,
  referenceFresh: boolean,
  gapPct: number,
): DriftReason | null {
  if (Math.abs(gapPct) > MAX_PLAUSIBLE_GAP_PCT) return "implausible_gap";
  if (!tokenFresh) return "stale_token";
  if (session.session === "pre") return "pre_market";
  if (session.session === "post") return "post_market";
  if (session.session === "closed") return "market_closed";
  if (session.nextCloseAt === null || now >= session.nextCloseAt) return "market_closed";
  if (!referenceFresh) return "stale_reference";
  return null;
}

export function isForeignListing(symbol: string | null): symbol is string {
  return symbol !== null && /^[A-Z0-9]{1,6}\.[A-Z]{1,3}$/.test(symbol) && !/^[A-Z]{1,5}\.[ABC]$/.test(symbol);
}

export function classifyForeignGap(input: Omit<ClassifyGapInput, "session">): GapVerdict {
  const { tokenPricePerShareUsd, tokenObservedAt, reference, now, maxTokenAgeMs = DEFAULT_MAX_TOKEN_AGE_MS, maxReferenceAgeMs = DEFAULT_MAX_FOREIGN_REFERENCE_AGE_MS } = input;
  assertPositivePrice("token price", tokenPricePerShareUsd);
  assertPositivePrice("reference price", reference.price);
  assertFinite("now", now);
  assertFinite("token observedAt", tokenObservedAt);
  assertMaxAge("maxTokenAgeMs", maxTokenAgeMs);
  assertMaxAge("maxReferenceAgeMs", maxReferenceAgeMs);
  const gapPct = (tokenPricePerShareUsd / reference.price - 1) * 100;
  const reason =
    Math.abs(gapPct) > MAX_PLAUSIBLE_GAP_PCT
      ? "implausible_gap"
      : !isFresh(now, reference.observedAt, maxReferenceAgeMs)
        ? "stale_reference"
        : isFresh(now, tokenObservedAt, maxTokenAgeMs)
          ? "foreign_session"
          : "stale_token";
  return { kind: "drift", actionable: false, gapPct, tokenPricePerShareUsd, fairValue: reference.price, reason, reference };
}

export function classifyGap(input: ClassifyGapInput): GapVerdict {
  const {
    tokenPricePerShareUsd,
    tokenObservedAt,
    reference,
    session,
    now,
    maxReferenceAgeMs = DEFAULT_MAX_REFERENCE_AGE_MS,
    maxTokenAgeMs = DEFAULT_MAX_TOKEN_AGE_MS,
  } = input;
  assertPositivePrice("token price", tokenPricePerShareUsd);
  assertPositivePrice("reference price", reference.price);
  assertFinite("now", now);
  assertFinite("token observedAt", tokenObservedAt);
  assertFinite("reference observedAt", reference.observedAt);
  assertMaxAge("maxReferenceAgeMs", maxReferenceAgeMs);
  assertMaxAge("maxTokenAgeMs", maxTokenAgeMs);
  if (Math.abs(now - session.asOf) > MAX_SESSION_AGE_MS) {
    throw new RangeError("Session state was computed for a different time than now");
  }

  const gapPct = (tokenPricePerShareUsd / reference.price - 1) * 100;
  const tokenFresh = isFresh(now, tokenObservedAt, maxTokenAgeMs);
  const referenceFresh = isFresh(now, reference.observedAt, maxReferenceAgeMs);
  const reason = driftReason(session, now, tokenFresh, referenceFresh, gapPct);

  if (reason === null) {
    return { kind: "premium", actionable: true, gapPct, tokenPricePerShareUsd, reference };
  }
  return {
    kind: "drift",
    actionable: false,
    gapPct,
    tokenPricePerShareUsd,
    fairValue: reference.price,
    reason,
    reference,
  };
}
