export const ALERT_SNAPSHOT_MAX_AGE_MS = 10 * 60 * 1000;
export const ALERT_OPPORTUNITY_MAX_AGE_MS = 15 * 60 * 1000;
export const ALERT_COOLDOWN_MS = 60 * 60 * 1000;
export const MIN_THRESHOLD_PCT = 0.1;
export const MAX_THRESHOLD_PCT = 20;
export const MAX_MIN_SIZE_USD = 50_000;
export const MAX_ACTIVE_ALERTS_PER_CHAT = 10;
export const MAX_FOLLOWS = 25;
export const MIN_THRESHOLD_BPS = 10;
export const MAX_THRESHOLD_BPS = 2000;

export type AlertDirection = "discount" | "premium";

export interface AlertRule {
  id: number;
  mint: string;
  direction: AlertDirection;
  thresholdPct: number;
  minSizeUsd: number;
  tradeSizeUsd: number | null;
  armed: boolean;
  lastFiredAt: number | null;
}

export interface AlertSnapshot {
  mint: string;
  gapPct: number | null;
  verdict: "premium" | "drift" | null;
  marketOpen: boolean;
  tokenPriceUsd: number;
  referencePrice: number | null;
  observedAt: number;
}

export interface AlertOpportunity {
  mint: string;
  side: "buy_token" | "sell_token";
  maxSizeUsd: number | null;
  computedAt: number;
}

export interface AlertFire {
  rule: AlertRule;
  snapshot: AlertSnapshot;
  fillableUsd: number | null;
}

export interface AlertEvaluation {
  fire: AlertFire[];
  rearm: number[];
}

type Check = { state: "met"; snapshot: AlertSnapshot; fillableUsd: number | null } | { state: "not_met" } | { state: "unknown" };

function check(rule: AlertRule, snapshot: AlertSnapshot | undefined, opportunity: AlertOpportunity | undefined, now: number): Check {
  if (!snapshot || now - snapshot.observedAt > ALERT_SNAPSHOT_MAX_AGE_MS || snapshot.observedAt > now + 60_000) return { state: "unknown" };
  if (!snapshot.marketOpen) return { state: "not_met" };
  if (snapshot.verdict !== "premium" || snapshot.gapPct === null) return { state: "unknown" };
  const gapMet = rule.direction === "discount" ? snapshot.gapPct <= -rule.thresholdPct : snapshot.gapPct >= rule.thresholdPct;
  if (!gapMet) return { state: "not_met" };

  const side = rule.direction === "discount" ? "buy_token" : "sell_token";
  const fresh = opportunity !== undefined && opportunity.side === side && now - opportunity.computedAt <= ALERT_OPPORTUNITY_MAX_AGE_MS;
  const usable = fresh ? opportunity!.maxSizeUsd : null;
  if (rule.minSizeUsd > 0) {
    if (!fresh) return { state: "unknown" };
    if ((usable ?? 0) < rule.minSizeUsd) return { state: "not_met" };
  }
  return { state: "met", snapshot, fillableUsd: usable };
}

export function evaluateAlerts(input: {
  rules: AlertRule[];
  snapshots: Map<string, AlertSnapshot>;
  opportunities: Map<string, AlertOpportunity>;
  now: number;
}): AlertEvaluation {
  const { rules, snapshots, opportunities, now } = input;
  const fire: AlertFire[] = [];
  const rearm: number[] = [];
  for (const rule of rules) {
    const result = check(rule, snapshots.get(rule.mint), opportunities.get(rule.mint), now);
    if (result.state === "not_met" && !rule.armed) rearm.push(rule.id);
    if (result.state !== "met" || !rule.armed) continue;
    if (rule.lastFiredAt !== null && now - rule.lastFiredAt < ALERT_COOLDOWN_MS) continue;
    fire.push({ rule, snapshot: result.snapshot, fillableUsd: result.fillableUsd });
  }
  return { fire, rearm };
}

export interface AlertSubject {
  tokenSymbol: string;
  issuerName: string;
  ticker: string;
}

function usd(value: number): string {
  return `$${value.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function wholeUsd(value: number): string {
  return `$${Math.round(value).toLocaleString("en-US")}`;
}

export function describeRule(rule: Pick<AlertRule, "direction" | "thresholdPct" | "minSizeUsd" | "tradeSizeUsd">, subject: AlertSubject): string {
  const relation = rule.direction === "discount" ? "below" : "above";
  const size = rule.minSizeUsd > 0 ? `, if at least ${wholeUsd(rule.minSizeUsd)} can be filled net of costs` : "";
  const order = rule.tradeSizeUsd ? `${rule.direction === "discount" ? "Buy" : "Sell"} ${wholeUsd(rule.tradeSizeUsd)} of ` : "";
  return `${order}${subject.tokenSymbol} (${subject.issuerName}) at least ${rule.thresholdPct}% ${relation} real ${subject.ticker}, while the market is open${size}`;
}

export function alertMessage(fired: AlertFire, subject: AlertSubject, tradeUrl: string): string {
  const { snapshot, rule, fillableUsd } = fired;
  const gap = snapshot.gapPct!;
  const relation = gap < 0 ? "below" : "above";
  const lines = [
    `Parallax alert #${rule.id}`,
    `${subject.tokenSymbol} (${subject.issuerName}) is ${Math.abs(gap).toFixed(2)}% ${relation} real ${subject.ticker}.`,
    snapshot.referencePrice
      ? `Token ${usd(snapshot.tokenPriceUsd)} vs real ${usd(snapshot.referencePrice)} per share. Market open.`
      : `Token ${usd(snapshot.tokenPriceUsd)} per share. Market open.`,
  ];
  if (fillableUsd !== null && fillableUsd > 0) lines.push(`Positive after costs up to about ${wholeUsd(fillableUsd)}.`);
  if (rule.tradeSizeUsd) {
    const buy = rule.direction === "discount";
    lines.push(
      `Your ${buy ? "buy" : "sell"} order: ${wholeUsd(rule.tradeSizeUsd)} of ${subject.tokenSymbol}.`,
      `Tap to review and sign in your wallet. Nothing is ${buy ? "bought" : "sold"} automatically.`,
      tradeUrl,
    );
  } else {
    lines.push(`Review the trade: ${tradeUrl}`);
  }
  lines.push(`Not financial advice. Reply /stop ${rule.id} to turn this alert off.`);
  return lines.join("\n");
}
