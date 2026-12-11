import type { AssetTokenView } from "@/lib/queries/asset";
import { verdictView, type VerdictView } from "@/lib/verdict";
import type { AssetClass, DriftReason } from "@/lib/domain/types";

const UNRELIABLE: ReadonlySet<DriftReason> = new Set(["stale_token", "implausible_gap"]);

const ASSET_CLASS_LABEL: Record<AssetClass, string> = {
  stock: "Stock",
  etf: "ETF",
  commodity: "Commodity",
};

const REFERENCE_SOURCE_LABEL: Record<string, string> = {
  finnhub: "Finnhub",
  jupiter: "Jupiter",
  coingecko_rates: "CoinGecko exchange rates",
};

export function assetClassLabel(assetClass: AssetClass): string {
  return ASSET_CLASS_LABEL[assetClass];
}

export function referenceSourceLabel(source: string | null): string {
  if (!source) return "unknown source";
  return REFERENCE_SOURCE_LABEL[source] ?? source;
}

export function formatMultiplier(multiplier: number): string {
  return multiplier.toFixed(4);
}

function hasReference(token: AssetTokenView): boolean {
  return token.latest !== null && token.latest.gapPct !== null && token.latest.referencePrice !== null;
}

function deepestOf(tokens: AssetTokenView[]): AssetTokenView | null {
  let best: AssetTokenView | null = null;
  for (const token of tokens) {
    const liquidity = token.latest?.liquidityUsd ?? Number.NEGATIVE_INFINITY;
    const bestLiquidity = best?.latest?.liquidityUsd ?? Number.NEGATIVE_INFINITY;
    if (!best || liquidity > bestLiquidity) best = token;
  }
  return best;
}

export function chooseHeadlineToken(tokens: AssetTokenView[]): AssetTokenView | null {
  return deepestOf(tokens.filter(hasReference)) ?? deepestOf(tokens.filter((token) => token.latest !== null));
}

export interface LineupHighlights {
  cheapestMint: string | null;
  deepestMint: string | null;
}

function uniqueExtreme(tokens: AssetTokenView[], value: (token: AssetTokenView) => number, pick: "min" | "max"): string | null {
  if (tokens.length < 2) return null;
  const sorted = [...tokens].sort((a, b) => (pick === "min" ? value(a) - value(b) : value(b) - value(a)));
  return value(sorted[0]) === value(sorted[1]) ? null : sorted[0].mint;
}

export function lineupHighlights(tokens: AssetTokenView[]): LineupHighlights {
  const eligible = tokens.filter(
    (token) => token.latest !== null && Number.isFinite(token.latest.tokenPriceUsd) && !(token.latest.driftReason && UNRELIABLE.has(token.latest.driftReason)),
  );
  const withLiquidity = eligible.filter((token) => token.latest?.liquidityUsd !== null && token.latest?.liquidityUsd !== undefined);
  return {
    cheapestMint: uniqueExtreme(eligible, (token) => token.latest!.tokenPriceUsd, "min"),
    deepestMint: uniqueExtreme(withLiquidity, (token) => token.latest!.liquidityUsd!, "max"),
  };
}

const BRIEF_DRIFT: Record<DriftReason, string> = {
  market_closed: "Market closed",
  pre_market: "Pre-market estimate",
  post_market: "After-hours estimate",
  stale_reference: "Reference out of date",
  stale_token: "Token not trading",
  implausible_gap: "Likely data mismatch",
  foreign_session: "Listed outside the US",
};

export function briefVerdict(latest: { gapPct: number | null; verdict: "premium" | "drift" | null; driftReason: DriftReason | null } | null): VerdictView {
  if (!latest) return { tone: "none", tradable: false, label: "No snapshot", detail: "Not recorded yet" };
  const view = verdictView(latest);
  if (view.tone === "none") return { ...view, detail: "No real price" };
  if (!view.tradable) return { ...view, detail: BRIEF_DRIFT[latest.driftReason ?? "market_closed"] };
  if (view.label === "In focus") return { ...view, detail: "At the real price" };
  return { ...view, detail: view.tone === "premium" ? "Token above real" : "Token below real" };
}

export function isPreIpo(rwaId: string): boolean {
  return rwaId.endsWith("-pre-ipo");
}
