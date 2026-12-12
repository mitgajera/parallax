import type { DriftReason } from "@/lib/domain/types";
import type { IssuerScore } from "@/lib/issuers/model";
import type { LandingRow } from "@/lib/landing/model";
import type { AssetSummary, AssetTokenView, GapPoint } from "@/lib/queries/asset";
import type { WeekendResult } from "@/lib/queries/weekend";
import type { Opportunity } from "@/lib/trade/types";

export type CardTone = "up" | "down" | "drift" | "neutral" | "token";

export interface CardLogo {
  ticker: string;
  image: string | null;
}

export interface CardRow {
  label: string;
  value: string;
  tone?: CardTone;
  note?: string;
  bar?: number;
}

export interface GapValue {
  text: string;
  tone: CardTone;
  arrow: "up" | "down" | null;
  state: string;
}

export interface CardValue {
  text: string;
  tone: CardTone;
  arrow: "up" | "down" | null;
  label: string;
  caption?: string;
}

export interface StripItem {
  logo: CardLogo;
  ticker: string;
  token: string;
  real: string;
  gap: GapValue;
}

export interface CardSpark {
  points: number[];
  caption: string;
  range: string;
}

export interface CardContent {
  kicker: string;
  title: string;
  subtitle: string;
  company?: { logo: CardLogo; name: string; tags: string[] };
  value?: CardValue;
  rows: CardRow[];
  bullets?: string[];
  spark?: CardSpark;
  strip?: { caption: string; items: StripItem[] };
  cta?: string;
  stamp: string;
  source?: string;
}

export const COINGECKO_SOURCE = "Data by CoinGecko · Reference prices by Finnhub";
export const BRAND_HEADLINE = "Every tokenized stock on Solana, priced against the real share";

export function money(value: number): string {
  return `$${value.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export function signedPct(value: number): string {
  const rounded = Number(value.toFixed(2));
  return `${rounded > 0 ? "+" : rounded < 0 ? "−" : ""}${Math.abs(rounded).toFixed(2)}%`;
}

export function compactMoney(value: number): string {
  if (value >= 1e9) return `$${(value / 1e9).toFixed(1)}B`;
  if (value >= 1e6) return `$${(value / 1e6).toFixed(1)}M`;
  if (value >= 1e3) return `$${(value / 1e3).toFixed(0)}K`;
  return `$${value.toFixed(0)}`;
}

export function nyStamp(timestamp: number): string {
  return `${new Intl.DateTimeFormat("en-US", {
    timeZone: "America/New_York",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  }).format(timestamp)} ET`;
}

function nyDay(timestamp: number): string {
  return new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", weekday: "short", month: "short", day: "numeric" }).format(timestamp);
}

const DRIFT_STATE: Record<DriftReason, string> = {
  market_closed: "Drift, market closed",
  pre_market: "Drift, pre-market",
  post_market: "Drift, after hours",
  stale_reference: "Stale reference price",
  stale_token: "Stale token price",
  implausible_gap: "Gap under review",
  foreign_session: "Drift, foreign listing",
};

export function driftState(reason: DriftReason | null): string {
  return DRIFT_STATE[reason ?? "market_closed"];
}

export function gapValue(input: { gapPct: number | null; verdict: "premium" | "drift" | null; driftReason: DriftReason | null }): GapValue | null {
  const { gapPct, verdict, driftReason } = input;
  if (gapPct === null || verdict === null || !Number.isFinite(gapPct)) return null;
  const text = signedPct(gapPct);
  const sign = Number(gapPct.toFixed(2));
  const arrow = sign > 0 ? "up" : sign < 0 ? "down" : null;
  if (verdict === "drift") return { text, tone: "drift", arrow, state: driftState(driftReason) };
  if (arrow === null) return { text, tone: "neutral", arrow, state: "In line, market open" };
  return arrow === "up"
    ? { text, tone: "up", arrow, state: "Token above real, market open" }
    : { text, tone: "down", arrow, state: "Token below real, market open" };
}

export function rowGap(row: Pick<LandingRow, "gapPct" | "tradable">, marketOpen: boolean): GapValue | null {
  const gap = gapValue({ gapPct: row.gapPct, verdict: row.tradable ? "premium" : "drift", driftReason: "market_closed" });
  if (gap && !row.tradable && marketOpen) return { ...gap, state: "Drift, not tradable" };
  return gap;
}

function marketState(open: boolean): string {
  return open ? "US market open" : "US market closed, gaps are drift";
}

export function brandCard(input: { rows: LandingRow[]; marketOpen: boolean; companies: number; recordedAt: number | null } | null, now: number): CardContent {
  const base: CardContent = {
    kicker: "Tokenized stocks on Solana",
    title: BRAND_HEADLINE,
    subtitle: "Market-session aware, netted for costs, honest about when a gap is tradable",
    rows: [],
    bullets: ["Token vs real share", "Market-session aware", "Every issuer side by side"],
    stamp: "",
  };
  if (!input) return base;
  const items = input.rows.slice(0, 4).flatMap((row): StripItem[] => {
    const gap = rowGap(row, input.marketOpen);
    if (!gap) return [];
    return [{ logo: { ticker: row.ticker, image: row.image }, ticker: row.ticker, token: money(row.tokenPrice), real: money(row.realPrice), gap }];
  });
  if (items.length === 0) return base;
  return {
    ...base,
    subtitle: `${input.companies} companies tracked against the real share, live from our snapshots.`,
    bullets: undefined,
    strip: { caption: marketState(input.marketOpen), items },
    stamp: nyStamp(input.recordedAt ?? now),
    source: COINGECKO_SOURCE,
  };
}

const SPARK_HOURS = 24;
const SPARK_BUCKET_MS = 30 * 60 * 1000;

export function gapSpark(history: readonly GapPoint[], mint: string, now: number): CardSpark | undefined {
  const since = now - SPARK_HOURS * 3_600_000;
  const buckets = new Map<number, number>();
  for (const point of history) {
    if (point.mint !== mint || point.t < since || !Number.isFinite(point.gapPct)) continue;
    buckets.set(Math.floor(point.t / SPARK_BUCKET_MS), point.gapPct);
  }
  const points = [...buckets.entries()].sort((a, b) => a[0] - b[0]).map(([, gap]) => gap);
  if (points.length < 6) return undefined;
  return { points, caption: "Gap, last 24h", range: `${signedPct(Math.min(...points))} to ${signedPct(Math.max(...points))}` };
}

export function assetCard(asset: AssetSummary, image: string | null, tokens: AssetTokenView[], headline: AssetTokenView | null, history: readonly GapPoint[], now: number): CardContent {
  const issuers = new Set(tokens.map((token) => token.issuerName)).size;
  const company = {
    logo: { ticker: asset.ticker, image },
    name: asset.name,
    tags: [asset.ticker, `${issuers} ${issuers === 1 ? "issuer" : "issuers"}`],
  };
  const base = { kicker: "Tokenized vs real", title: asset.name, subtitle: `${asset.ticker} tokenized on Solana`, company, source: COINGECKO_SOURCE };
  const latest = headline?.latest ?? null;
  if (!headline || !latest) {
    return { ...base, value: { text: "No data", tone: "neutral", arrow: null, label: "No recent token price recorded" }, rows: [], stamp: nyStamp(now) };
  }
  const gap = gapValue(latest);
  const rows: CardRow[] = [];
  if (latest.referencePrice !== null) rows.push({ label: `Real ${asset.referenceSymbol ?? asset.ticker} share`, value: money(latest.referencePrice) });
  rows.push({ label: "Token per share", value: money(latest.tokenPriceUsd), tone: "token", note: `${headline.symbol} · ${headline.issuerName}` });
  return {
    ...base,
    value: gap
      ? { text: gap.text, tone: gap.tone, arrow: gap.arrow, label: gap.state, caption: "Token vs real share" }
      : { text: "n/a", tone: "neutral", arrow: null, label: "No real-world price to compare", caption: "Token vs real share" },
    rows,
    spark: gapSpark(history, headline.mint, now),
    stamp: nyStamp(latest.observedAt),
  };
}

export function tradeCard(listing: { symbol: string; issuerName: string; assetName: string; ticker: string; image: string | null }, token: AssetTokenView | null, now: number): CardContent {
  const latest = token?.latest ?? null;
  const gap = latest ? gapValue(latest) : null;
  const rows: CardRow[] = [];
  if (latest) {
    rows.push({ label: "Token per share", value: money(latest.tokenPriceUsd), tone: "token" });
    if (latest.referencePrice !== null) rows.push({ label: `Real ${listing.ticker} share`, value: money(latest.referencePrice) });
  }
  return {
    kicker: "Trade",
    title: `Trade ${listing.symbol}`,
    subtitle: `${listing.assetName} · ${listing.issuerName}`,
    company: { logo: { ticker: listing.ticker, image: listing.image }, name: `Trade ${listing.symbol}`, tags: [listing.assetName, listing.issuerName] },
    value: gap
      ? { text: gap.text, tone: gap.tone, arrow: gap.arrow, label: gap.state, caption: "Token vs real share" }
      : { text: "n/a", tone: "neutral", arrow: null, label: latest ? "No real-world price to compare" : "Gap unavailable right now", caption: "Token vs real share" },
    rows,
    cta: "Trade on Parallax",
    stamp: nyStamp(latest?.observedAt ?? now),
    source: latest ? COINGECKO_SOURCE : undefined,
  };
}

export function marketsCard(input: { rows: LandingRow[]; marketOpen: boolean; companies: number; tokens: number; issuers: number }, now: number): CardContent {
  const [widest] = [...input.rows].sort((a, b) => Math.abs(b.gapPct) - Math.abs(a.gapPct));
  const gap = widest ? rowGap(widest, input.marketOpen) : null;
  return {
    kicker: "Markets",
    title: "Every tokenized stock on Solana against its real price",
    subtitle: "Grouped by company, every issuer compared",
    value: gap && widest ? { text: gap.text, tone: gap.tone, arrow: gap.arrow, label: gap.state, caption: `Widest gap now · ${widest.ticker}` } : undefined,
    rows: [
      { label: "Companies", value: String(input.companies) },
      { label: "Tokens", value: String(input.tokens) },
      { label: "Issuers", value: String(input.issuers) },
    ],
    stamp: nyStamp(now),
    source: COINGECKO_SOURCE,
  };
}

export function opportunitiesCard(input: { rows: Opportunity[]; marketOpen: boolean }, now: number): CardContent {
  const base = {
    kicker: "Opportunities",
    title: "Gaps you can trade, netted for costs",
    subtitle: "Fees and slippage from live Jupiter quotes",
    stamp: nyStamp(now),
    source: "Data by CoinGecko · Quotes by Jupiter",
  };
  if (!input.marketOpen) {
    return { ...base, rows: [], bullets: ["Gross gap, costs, net edge", "Max size from quotes", "Only while the market is open"], value: { text: "Closed", tone: "drift", arrow: null, label: "US market closed, gaps are drift and not tradable", caption: "Right now" } };
  }
  const positive = input.rows.filter((row) => row.bestNetPct !== null && row.bestNetPct > 0);
  const [best] = positive;
  return {
    ...base,
    value: best
      ? { text: signedPct(best.bestNetPct!), tone: "up", arrow: "up", label: `${best.tokenSymbol} · ${best.issuerName}`, caption: "Best net edge after costs" }
      : { text: "0", tone: "neutral", arrow: null, label: "No gap clears costs right now", caption: "Net positive after costs" },
    rows: [
      { label: "Gaps checked", value: String(input.rows.length) },
      { label: "Net positive after costs", value: String(positive.length) },
      ...(best?.maxSizeUsd ? [{ label: `Max size, ${best.tokenSymbol}`, value: compactMoney(best.maxSizeUsd) }] : []),
    ],
  };
}

export function weekendCard(latest: WeekendResult | undefined, now: number): CardContent {
  const base = { kicker: "Weekend Signal", title: "Do weekend token moves call Monday's open?", source: COINGECKO_SOURCE, stamp: nyStamp(now) };
  if (!latest) {
    return { ...base, subtitle: "The first weekend is still being scored.", value: { text: "n/a", tone: "neutral", arrow: null, label: "Not scored yet" }, rows: [] };
  }
  const { summary } = latest;
  return {
    ...base,
    subtitle: `${nyDay(latest.closure.closeAt)} close to ${nyDay(latest.closure.openAt)} open`,
    value: {
      text: summary.directionHitPct === null ? "n/a" : `${Math.round(summary.directionHitPct)}%`,
      tone: "neutral",
      arrow: null,
      caption: "Direction called right",
      label: summary.directionHitPct === null ? "Not enough assets" : `${summary.directionHits} of ${summary.scored} assets`,
    },
    rows: [
      { label: "Median error", value: summary.medianAbsErrorPct === null ? "n/a" : `${summary.medianAbsErrorPct.toFixed(2)} pts` },
      {
        label: "vs no-move guess",
        value: summary.errorReductionPct === null ? "n/a" : `${Math.abs(Math.round(summary.errorReductionPct))}% ${summary.errorReductionPct >= 0 ? "better" : "worse"}`,
      },
      { label: "Assets scored", value: String(summary.scored) },
    ],
  };
}

export function issuersCard(issuers: IssuerScore[], now: number): CardContent {
  const ranked = issuers.filter((issuer) => issuer.score !== null && issuer.medianAbsGapPct !== null);
  const [top] = ranked;
  return {
    kicker: "Issuer Tracking Score",
    title: "Who tracks the real price best",
    subtitle: "Open-market gaps over the last 7 days",
    value: top
      ? { text: String(top.score), tone: "neutral", arrow: null, caption: "Top score", label: `${top.issuerName} leads` }
      : { text: "n/a", tone: "neutral", arrow: null, label: "Not enough data yet" },
    rows: ranked.slice(0, 3).map((issuer, index) => ({
      label: `#${index + 1} ${issuer.issuerName}`,
      value: String(issuer.score),
      note: `${issuer.medianAbsGapPct!.toFixed(2)}% median gap`,
      bar: issuer.score!,
    })),
    stamp: nyStamp(now),
    source: COINGECKO_SOURCE,
  };
}

export interface RadarCardInput {
  debtUsd: number;
  stockCollateralUsd: number;
  loans: number;
  atTenPct: { debtUsd: number; loans: number } | null;
  atTwentyPct: { debtUsd: number; loans: number } | null;
}

export function radarCard(input: RadarCardInput, now: number): CardContent {
  const rows: CardRow[] = [
    { label: "Stock collateral", value: compactMoney(input.stockCollateralUsd) },
    { label: "Debt backed by it", value: compactMoney(input.debtUsd) },
  ];
  if (input.atTwentyPct) rows.push({ label: "Past the line at −20%", value: compactMoney(input.atTwentyPct.debtUsd), note: `${input.atTwentyPct.loans} loans` });
  return {
    kicker: "Liquidation Radar",
    title: "Kamino loans backed by tokenized stocks",
    subtitle: `${input.loans.toLocaleString("en-US")} loans read live from Solana`,
    value: input.atTenPct
      ? { text: compactMoney(input.atTenPct.debtUsd), tone: "neutral", arrow: null, caption: "If stocks open 10% lower", label: `of debt crosses the liquidation line, ${input.atTenPct.loans} loans` }
      : { text: "n/a", tone: "neutral", arrow: null, label: "Not available" },
    source: "Loans read from Kamino on Solana · Prices by Kamino oracles",
    rows,
    stamp: nyStamp(now),
  };
}

export interface FeatureCopy {
  kicker: string;
  title: string;
  subtitle: string;
  bullets: string[];
}

export const FEATURES = {
  holdings: {
    kicker: "Holdings",
    title: "What a wallet's tokenized stocks are really worth",
    subtitle: "Token value against real value, for any Solana wallet",
    bullets: ["Token vs real value", "Drift labelled", "Lookalike tokens flagged"],
  },
  alerts: {
    kicker: "Alerts",
    title: "Telegram alerts when a gap opens",
    subtitle: "Personal alerts for your watchlist and the wallet you hold",
    bullets: ["Only while the US market is open", "Re-arms once the gap closes", "No account needed"],
  },
  profile: {
    kicker: "Profile",
    title: "Your account on Parallax",
    subtitle: "Wallet, portfolio, alerts and watchlist in one place",
    bullets: ["Read-only wallet link", "You sign every trade", "Activity stays on this device"],
  },
  terms: {
    kicker: "Terms and risks",
    title: "What Parallax is, and what it is not",
    subtitle: "The risks of trading tokenized stocks on Solana",
    bullets: ["Not financial advice", "Never holds your funds", "You sign every trade"],
  },
  markets: {
    kicker: "Markets",
    title: "Every tokenized stock on Solana against its real price",
    subtitle: "Grouped by company, every issuer compared",
    bullets: ["Token vs real share", "Market-session aware", "Every issuer side by side"],
  },
  opportunities: {
    kicker: "Opportunities",
    title: "Gaps you can trade, netted for costs",
    subtitle: "Fees and slippage from live Jupiter quotes",
    bullets: ["Gross gap, costs, net edge", "Max size from quotes", "Only while the market is open"],
  },
  weekend: {
    kicker: "Weekend Signal",
    title: "Do weekend token moves call Monday's open?",
    subtitle: "Weekend token moves, scored against the real Monday open",
    bullets: ["Committed on Solana", "Scored against the real open", "Every weekend, in public"],
  },
  radar: {
    kicker: "Liquidation Radar",
    title: "Kamino loans backed by tokenized stocks",
    subtitle: "Which loans get liquidated if Wall Street opens lower",
    bullets: ["Read live from Solana", "Stress curve by opening drop", "Nearest loans to the line"],
  },
  issuers: {
    kicker: "Issuer Tracking Score",
    title: "Who tracks the real price best",
    subtitle: "Open-market gaps over the last 7 days",
    bullets: ["Scored from our own snapshots", "Open market only", "Every issuer ranked"],
  },
  asset: {
    kicker: "Tokenized vs real",
    title: "Tokenized stocks on Solana",
    subtitle: "Priced against the real share, every issuer side by side",
    bullets: ["Token vs real share", "Drift labelled", "Every issuer side by side"],
  },
  trade: {
    kicker: "Trade",
    title: "Trade tokenized stocks on Solana",
    subtitle: "Quote, check the gap, and sign in your wallet",
    bullets: ["Gap shown before you buy", "Paper mode", "You sign every trade"],
  },
} satisfies Record<string, FeatureCopy>;

export function featureCard(copy: FeatureCopy): CardContent {
  return { kicker: copy.kicker, title: copy.title, subtitle: copy.subtitle, bullets: copy.bullets, rows: [], stamp: "" };
}
