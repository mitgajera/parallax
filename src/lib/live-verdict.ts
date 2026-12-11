import type { AssetClass, DriftReason, MarketSession } from "@/lib/domain/types";

export const LIVE_MAX_AGE_MS = 15 * 60 * 1000;

const CLOSED_REASON: Record<Exclude<MarketSession, "open">, DriftReason> = {
  pre: "pre_market",
  post: "post_market",
  closed: "market_closed",
};

interface VerdictRow {
  observedAt: number;
  referenceObservedAt?: number | null;
  verdict: "premium" | "drift" | null;
  driftReason: DriftReason | null;
}

export interface LiveSessions {
  equities: { session: MarketSession };
  commodities: { session: MarketSession };
}

export function liveVerdict<T extends VerdictRow>(row: T, assetClass: AssetClass, sessions: LiveSessions | null, now: number): T {
  if (row.verdict !== "premium") return row;
  if (!sessions) return { ...row, verdict: "drift", driftReason: "market_closed" };
  const session = (assetClass === "commodity" ? sessions.commodities : sessions.equities).session;
  if (session !== "open") return { ...row, verdict: "drift", driftReason: CLOSED_REASON[session] };
  const evidenceAt = Math.min(row.observedAt, row.referenceObservedAt ?? row.observedAt);
  if (now - evidenceAt > LIVE_MAX_AGE_MS) return { ...row, verdict: "drift", driftReason: "stale_reference" };
  return row;
}
