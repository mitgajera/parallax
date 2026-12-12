import type { AlertCompany, AlertToken } from "./parts";

export type FollowDirection = "discount" | "premium" | "both";
export type PreviewState = "fires" | "under" | "drift" | "none";

export interface PreviewRow {
  company: AlertCompany;
  token: AlertToken | null;
  state: PreviewState;
}

const RANK: Record<PreviewState, number> = { fires: 0, under: 1, drift: 2, none: 3 };

export function meetsRule(gapPct: number, thresholdBps: number, direction: FollowDirection): boolean {
  const threshold = thresholdBps / 100;
  if (direction === "discount") return gapPct <= -threshold;
  if (direction === "premium") return gapPct >= threshold;
  return Math.abs(gapPct) >= threshold;
}

export function previewRows(companies: AlertCompany[], thresholdBps: number, direction: FollowDirection): PreviewRow[] {
  const valid = Number.isFinite(thresholdBps) && thresholdBps > 0;
  return companies
    .map((company): PreviewRow => {
      const priced = company.tokens.filter((token) => token.gapPct !== null);
      const fire = valid ? priced.find((token) => token.tradable && meetsRule(token.gapPct!, thresholdBps, direction)) : undefined;
      if (fire) return { company, token: fire, state: "fires" };
      const top = priced.find((token) => token.tradable) ?? priced[0];
      if (!top) return { company, token: null, state: "none" };
      return { company, token: top, state: top.tradable ? "under" : "drift" };
    })
    .sort((a, b) => RANK[a.state] - RANK[b.state] || Math.abs(b.token?.gapPct ?? 0) - Math.abs(a.token?.gapPct ?? 0));
}

export function listTickers(tickers: string[], max = 3): string {
  if (tickers.length <= max) {
    return tickers.length <= 1 ? (tickers[0] ?? "") : `${tickers.slice(0, -1).join(", ")} or ${tickers[tickers.length - 1]}`;
  }
  return `any of ${tickers.length} companies`;
}

export function quietLabel(quiet: { start: number; end: number }, timeZone: string): string {
  const hour = (h: number) => `${String(h).padStart(2, "0")}:00`;
  return `${hour(quiet.start)} to ${hour(quiet.end)} ${timeZone.replace(/_/g, " ")}`;
}
