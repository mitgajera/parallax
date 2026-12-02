import type { DriftReason, GapVerdict, ReferenceQuote, SessionState } from "@/lib/domain/types";

export const DEFAULT_MAX_REFERENCE_AGE_MS = 10 * 60 * 1000;
export const DEFAULT_MAX_TOKEN_AGE_MS = 10 * 60 * 1000;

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

function driftReason(session: SessionState, tokenFresh: boolean, referenceFresh: boolean): DriftReason | null {
  if (!tokenFresh) return "stale_token";
  if (session.session === "pre") return "pre_market";
  if (session.session === "post") return "post_market";
  if (session.session === "closed") return "market_closed";
  if (!referenceFresh) return "stale_reference";
  return null;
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

  const gapPct = (tokenPricePerShareUsd / reference.price - 1) * 100;
  const tokenFresh = now - tokenObservedAt <= maxTokenAgeMs;
  const referenceFresh = now - reference.observedAt <= maxReferenceAgeMs;
  const reason = driftReason(session, tokenFresh, referenceFresh);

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
