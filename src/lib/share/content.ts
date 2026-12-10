import type { IssuerScore } from "@/lib/issuers/model";
import type { AssetSummary, AssetTokenView } from "@/lib/queries/asset";
import type { WeekendResult } from "@/lib/queries/weekend";
import { verdictView } from "@/lib/verdict";

export type CardTone = "premium" | "discount" | "drift" | "neutral";

export interface CardRow {
  label: string;
  value: string;
  tone?: CardTone;
  bar?: number;
}

export interface CardContent {
  kicker: string;
  title: string;
  subtitle: string;
  value: string;
  valueTone: CardTone;
  valueLabel: string;
  rows: CardRow[];
  stamp: string;
  source?: string;
}

function money(value: number): string {
  return `$${value.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function signedPct(value: number): string {
  const rounded = Number(value.toFixed(2));
  return `${rounded > 0 ? "+" : rounded < 0 ? "−" : ""}${Math.abs(rounded).toFixed(2)}%`;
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

export function assetCard(asset: AssetSummary, tokens: AssetTokenView[]): CardContent {
  const token = tokens.find((candidate) => candidate.latest?.gapPct !== null && candidate.latest !== null) ?? tokens.find((candidate) => candidate.latest);
  const title = `${asset.ticker} · ${asset.name}`;
  const latest = token?.latest ?? null;
  if (!token || !latest) {
    return { kicker: "Tokenized vs real", title, subtitle: "No recent token price", value: "n/a", valueTone: "neutral", valueLabel: "No data yet", rows: [], stamp: "" };
  }
  const view = verdictView(latest);
  const tone: CardTone = view.tone === "none" ? "neutral" : view.tone;
  const rows: CardRow[] = [{ label: `${token.symbol} (${token.issuerName})`, value: `${money(latest.tokenPriceUsd)} per share` }];
  if (latest.referencePrice !== null) rows.push({ label: `Real ${asset.referenceSymbol ?? asset.ticker}`, value: money(latest.referencePrice) });
  if (tokens.length > 1) rows.push({ label: "Issuers tracked", value: String(tokens.length) });
  return {
    kicker: "Tokenized vs real",
    title,
    subtitle: view.detail,
    value: latest.gapPct === null ? "n/a" : signedPct(latest.gapPct),
    valueTone: tone,
    valueLabel: view.tradable ? `${view.label}, market open` : `${view.label}, not tradable`,
    rows,
    stamp: nyStamp(latest.observedAt),
  };
}

export function weekendCard(latest: WeekendResult | undefined, now: number): CardContent {
  if (!latest) {
    return {
      kicker: "Weekend Signal",
      title: "Do weekend token moves call Monday's open?",
      subtitle: "The first weekend is still being scored.",
      value: "n/a",
      valueTone: "neutral",
      valueLabel: "Not scored yet",
      rows: [],
      stamp: nyStamp(now),
    };
  }
  const { summary } = latest;
  const rows: CardRow[] = [
    { label: "Median error", value: summary.medianAbsErrorPct === null ? "n/a" : `${summary.medianAbsErrorPct.toFixed(2)} pts` },
    {
      label: "vs no-move guess",
      value: summary.errorReductionPct === null ? "n/a" : `${Math.abs(Math.round(summary.errorReductionPct))}% ${summary.errorReductionPct >= 0 ? "better" : "worse"}`,
    },
    { label: "Assets scored", value: String(summary.scored) },
  ];
  return {
    kicker: "Weekend Signal",
    title: "Weekend token moves vs Monday's open",
    subtitle: `${nyDay(latest.closure.closeAt)} close to ${nyDay(latest.closure.openAt)} open`,
    value: summary.directionHitPct === null ? "n/a" : `${Math.round(summary.directionHitPct)}%`,
    valueTone: "neutral",
    valueLabel: summary.directionHitPct === null ? "Not enough assets" : `direction right, ${summary.directionHits} of ${summary.scored}`,
    rows,
    stamp: nyStamp(now),
  };
}

function nyDay(timestamp: number): string {
  return new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", weekday: "short", month: "short", day: "numeric" }).format(timestamp);
}

export function issuersCard(issuers: IssuerScore[], now: number): CardContent {
  const ranked = issuers.filter((issuer) => issuer.score !== null);
  const [top] = ranked;
  return {
    kicker: "Issuer Tracking Score",
    title: "Who tracks the real price best",
    subtitle: "Open-market gaps over the last 7 days",
    value: top ? String(top.score) : "n/a",
    valueTone: "neutral",
    valueLabel: top ? `${top.issuerName} leads` : "Not enough data yet",
    rows: ranked.slice(0, 4).map((issuer, index) => ({
      label: `#${index + 1} ${issuer.issuerName}`,
      value: `${issuer.score} · ${issuer.medianAbsGapPct!.toFixed(2)}% gap`,
      bar: issuer.score!,
    })),
    stamp: nyStamp(now),
  };
}

export interface RadarCardInput {
  debtUsd: number;
  stockCollateralUsd: number;
  loans: number;
  atTenPct: { debtUsd: number; loans: number } | null;
  atTwentyPct: { debtUsd: number; loans: number } | null;
}

function compactMoney(value: number): string {
  if (value >= 1e6) return `$${(value / 1e6).toFixed(1)}M`;
  if (value >= 1e3) return `$${(value / 1e3).toFixed(0)}K`;
  return `$${value.toFixed(0)}`;
}

export function radarCard(input: RadarCardInput, now: number): CardContent {
  const rows: CardRow[] = [
    { label: "Stock collateral", value: compactMoney(input.stockCollateralUsd) },
    { label: "Debt backed by it", value: compactMoney(input.debtUsd) },
  ];
  if (input.atTwentyPct) {
    rows.push({ label: "Past the line at −20%", value: `${compactMoney(input.atTwentyPct.debtUsd)}, ${input.atTwentyPct.loans} loans`, tone: "premium" });
  }
  return {
    kicker: "Liquidation Radar",
    title: "Kamino loans backed by tokenized stocks",
    subtitle: `${input.loans.toLocaleString("en-US")} loans read live from Solana`,
    value: input.atTenPct ? compactMoney(input.atTenPct.debtUsd) : "n/a",
    valueTone: "premium",
    valueLabel: input.atTenPct ? "of debt past the liquidation line if stocks open 10% lower" : "Not available",
    source: "Loans read from Kamino on Solana · Prices by Kamino oracles",
    rows,
    stamp: nyStamp(now),
  };
}
