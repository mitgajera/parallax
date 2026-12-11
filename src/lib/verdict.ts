import type { DriftReason } from "@/lib/domain/types";

export type Tone = "premium" | "discount" | "drift" | "none";

export interface VerdictView {
  tone: Tone;
  tradable: boolean;
  label: string;
  detail: string;
}

const DRIFT_COPY: Record<DriftReason, { label: string; detail: string }> = {
  market_closed: { label: "Drift", detail: "Market closed. Gap vs last close, not tradable." },
  pre_market: { label: "Drift", detail: "Pre-market. No live reference, gap is an estimate." },
  post_market: { label: "Drift", detail: "After hours. No live reference, gap is an estimate." },
  stale_reference: { label: "Stale", detail: "Reference price is out of date." },
  stale_token: { label: "Stale", detail: "Token price has not traded recently." },
  implausible_gap: { label: "Check", detail: "Gap too large to be real. Likely a unit or data mismatch." },
  foreign_session: { label: "Drift", detail: "Listed outside the US. Gap vs the share price in USD; we do not track that exchange's hours, so it is never shown as tradable." },
};

export function verdictView(input: {
  gapPct: number | null;
  verdict: "premium" | "drift" | null;
  driftReason: DriftReason | null;
  referenceSymbol?: string | null;
  listedAs?: string | null;
}): VerdictView {
  const { gapPct, verdict, driftReason } = input;
  if (input.listedAs) {
    return { tone: "none", tradable: false, label: "Listed", detail: `Now listed as ${input.listedAs}. This token is not one share and no ratio is published, so no gap is shown.` };
  }
  if (gapPct === null || verdict === null) {
    if (input.referenceSymbol?.endsWith(".HK")) {
      return { tone: "none", tradable: false, label: "HK listing", detail: "No USD share price for this Hong Kong listing right now." };
    }
    return { tone: "none", tradable: false, label: "No reference", detail: "No real-world price to compare against." };
  }
  if (verdict === "drift") {
    const copy = DRIFT_COPY[driftReason ?? "market_closed"];
    return { tone: "drift", tradable: false, ...copy };
  }
  if (Math.abs(gapPct) < 0.1) {
    return { tone: "premium", tradable: true, label: "In focus", detail: "Token trades at the real price." };
  }
  return gapPct > 0
    ? { tone: "premium", tradable: true, label: "Premium", detail: "Token trades above the real price." }
    : { tone: "discount", tradable: true, label: "Discount", detail: "Token trades below the real price." };
}
