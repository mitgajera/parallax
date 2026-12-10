export const ISSUER_WINDOW_DAYS = 7;
export const MIN_TRACKING_SAMPLES = 30;
export const MIN_TRACKING_LIQUIDITY_USD = 25_000;
export const COST_PROBE_SIZE_USD = 1_000;

export interface TokenTracking {
  mint: string;
  symbol: string;
  issuerId: string | null;
  issuerName: string;
  rwaId: string;
  ticker: string;
  assetName: string;
  samples: number;
  medianAbsGapPct: number;
  p90AbsGapPct: number;
  meanGapPct: number;
  medianLiquidityUsd: number | null;
  roundTripCostPct: number | null;
}

export interface IssuerCatalogEntry {
  issuerName: string;
  issuerId: string | null;
  tokenCount: number;
}

export type TokenEligibility = "ranked" | "few_samples" | "thin";

export interface ScoredToken extends TokenTracking {
  eligibility: TokenEligibility;
  score: number | null;
}

export interface IssuerScore {
  issuerName: string;
  issuerId: string | null;
  score: number | null;
  medianAbsGapPct: number | null;
  p90AbsGapPct: number | null;
  biasPct: number | null;
  roundTripCostPct: number | null;
  costCoverage: number;
  liquidityUsd: number;
  rankedCount: number;
  trackedCount: number;
  tokenCount: number;
  samples: number;
  headToHead: { wins: number; contests: number };
  tokens: ScoredToken[];
}

function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

export function trackingScore(medianAbsGapPct: number, p90AbsGapPct: number): number {
  const error = (medianAbsGapPct + p90AbsGapPct) / 2;
  return Math.max(0, Math.min(100, Math.round(100 - 100 * error)));
}

export function eligibility(token: Pick<TokenTracking, "samples" | "medianLiquidityUsd">): TokenEligibility {
  if (token.samples < MIN_TRACKING_SAMPLES) return "few_samples";
  if ((token.medianLiquidityUsd ?? 0) < MIN_TRACKING_LIQUIDITY_USD) return "thin";
  return "ranked";
}

export function roundTripCostAt(ladder: { sizeUsd: number; entryCostPct: number; exitCostPct: number }[], sizeUsd = COST_PROBE_SIZE_USD): number | null {
  const rung = ladder.find((row) => row.sizeUsd === sizeUsd);
  if (!rung || !Number.isFinite(rung.entryCostPct) || !Number.isFinite(rung.exitCostPct)) return null;
  return rung.entryCostPct + rung.exitCostPct;
}

function byLiquidity(a: ScoredToken, b: ScoredToken): number {
  return (b.medianLiquidityUsd ?? 0) - (a.medianLiquidityUsd ?? 0) || b.samples - a.samples || a.symbol.localeCompare(b.symbol);
}

function headToHead(ranked: ScoredToken[]): Map<string, { wins: number; contests: number }> {
  const byAsset = new Map<string, Map<string, ScoredToken>>();
  for (const token of [...ranked].sort(byLiquidity)) {
    const issuers = byAsset.get(token.rwaId) ?? new Map<string, ScoredToken>();
    if (!issuers.has(token.issuerName)) issuers.set(token.issuerName, token);
    byAsset.set(token.rwaId, issuers);
  }
  const tally = new Map<string, { wins: number; contests: number }>();
  for (const issuers of byAsset.values()) {
    if (issuers.size < 2) continue;
    const best = Math.min(...[...issuers.values()].map((token) => token.medianAbsGapPct));
    for (const [name, token] of issuers) {
      const entry = tally.get(name) ?? { wins: 0, contests: 0 };
      entry.contests++;
      if (token.medianAbsGapPct === best) entry.wins++;
      tally.set(name, entry);
    }
  }
  return tally;
}

export function rankIssuers(tokens: TokenTracking[], catalog: IssuerCatalogEntry[] = []): IssuerScore[] {
  const groups = new Map<string, ScoredToken[]>();
  for (const token of tokens) {
    const status = eligibility(token);
    const scored: ScoredToken = { ...token, eligibility: status, score: status === "ranked" ? trackingScore(token.medianAbsGapPct, token.p90AbsGapPct) : null };
    groups.set(token.issuerName, [...(groups.get(token.issuerName) ?? []), scored]);
  }
  const contests = headToHead([...groups.values()].flat().filter((token) => token.eligibility === "ranked"));
  const listed = new Map(catalog.map((entry) => [entry.issuerName, entry]));

  const issuers = [...groups.entries()].map(([issuerName, group]): IssuerScore => {
    const ranked = group.filter((token) => token.eligibility === "ranked");
    const scores = ranked.map((token) => token.score!);
    const costs = ranked.map((token) => token.roundTripCostPct).filter((cost): cost is number => cost !== null);
    return {
      issuerName,
      issuerId: group.find((token) => token.issuerId !== null)?.issuerId ?? null,
      score: scores.length === 0 ? null : Math.round(scores.reduce((sum, score) => sum + score, 0) / scores.length),
      medianAbsGapPct: median(ranked.map((token) => token.medianAbsGapPct)),
      p90AbsGapPct: median(ranked.map((token) => token.p90AbsGapPct)),
      biasPct: median(ranked.map((token) => token.meanGapPct)),
      roundTripCostPct: median(costs),
      costCoverage: costs.length,
      liquidityUsd: ranked.reduce((sum, token) => sum + (token.medianLiquidityUsd ?? 0), 0),
      rankedCount: ranked.length,
      trackedCount: group.length,
      tokenCount: Math.max(group.length, listed.get(issuerName)?.tokenCount ?? 0),
      samples: group.reduce((sum, token) => sum + token.samples, 0),
      headToHead: contests.get(issuerName) ?? { wins: 0, contests: 0 },
      tokens: [...group].sort(byLiquidity),
    };
  });

  for (const entry of catalog) {
    if (groups.has(entry.issuerName)) continue;
    issuers.push({
      issuerName: entry.issuerName,
      issuerId: entry.issuerId,
      score: null,
      medianAbsGapPct: null,
      p90AbsGapPct: null,
      biasPct: null,
      roundTripCostPct: null,
      costCoverage: 0,
      liquidityUsd: 0,
      rankedCount: 0,
      trackedCount: 0,
      tokenCount: entry.tokenCount,
      samples: 0,
      headToHead: { wins: 0, contests: 0 },
      tokens: [],
    });
  }

  return issuers.sort((a, b) => {
    if (a.score === null || b.score === null) {
      if (a.score !== null) return -1;
      if (b.score !== null) return 1;
      return b.samples - a.samples || a.issuerName.localeCompare(b.issuerName);
    }
    return b.score - a.score || a.medianAbsGapPct! - b.medianAbsGapPct! || b.liquidityUsd - a.liquidityUsd;
  });
}
