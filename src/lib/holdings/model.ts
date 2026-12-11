import type { Asset, DriftReason } from "@/lib/domain/types";
import { rawToUiAmount } from "@/lib/pricing/units";

export const MAX_SNAPSHOT_AGE_MS = 24 * 60 * 60 * 1000;

export interface HeldBalance {
  mint: string;
  amountRaw: bigint;
  decimals: number;
}

export interface LatestTokenSnapshot {
  mint: string;
  tokenPriceUsd: number;
  multiplier: number | null;
  gapPct: number | null;
  verdict: "premium" | "drift" | null;
  driftReason: DriftReason | null;
  observedAt: number;
}

export interface HeldTokenInfo {
  symbol: string;
  name: string;
  isVerified: boolean;
}

export interface Position {
  mint: string;
  rwaId: string;
  ticker: string;
  assetName: string;
  tokenSymbol: string;
  issuerName: string;
  shares: number;
  pricePerShareUsd: number | null;
  valueUsd: number | null;
  realValueUsd: number | null;
  carriedUsd: number | null;
  gapPct: number | null;
  verdict: "premium" | "drift" | null;
  driftReason: DriftReason | null;
  observedAt: number | null;
}

export interface ImpostorTarget {
  mint: string;
  rwaId: string;
  ticker: string;
  tokenSymbol: string;
  issuerName: string;
}

export interface Impostor {
  mint: string;
  symbol: string;
  name: string;
  amount: number;
  matchedBy: "symbol" | "name";
  lookalikeOf: ImpostorTarget[];
}

export interface HoldingsSummary {
  valueUsd: number;
  comparedValueUsd: number;
  realValueUsd: number;
  carriedUsd: number;
  pricedCount: number;
  unpricedCount: number;
}

export interface MarkedToken {
  mint: string;
  rwaId: string;
  ticker: string;
  tokenSymbol: string;
  pricePerShareUsd: number | null;
  gapPct: number | null;
  verdict: "premium" | "drift" | null;
  observedAt: number | null;
}

export interface Holdings {
  positions: Position[];
  impostors: Impostor[];
  summary: HoldingsSummary;
}

export function normalizeLabel(value: string): string {
  return value.toUpperCase().replace(/[^A-Z0-9]/g, "");
}

interface Listing {
  asset: Asset;
  target: ImpostorTarget;
}

export interface RegistryIndex {
  byMint: Map<string, Listing>;
  bySymbol: Map<string, ImpostorTarget[]>;
  byName: Map<string, ImpostorTarget[]>;
}

function push(map: Map<string, ImpostorTarget[]>, key: string, target: ImpostorTarget): void {
  if (!key) return;
  const list = map.get(key);
  if (list) list.push(target);
  else map.set(key, [target]);
}

export function indexRegistry(assets: Asset[]): RegistryIndex {
  const byMint = new Map<string, Listing>();
  const bySymbol = new Map<string, ImpostorTarget[]>();
  const byName = new Map<string, ImpostorTarget[]>();
  for (const asset of assets) {
    for (const token of asset.tokens) {
      const target = { mint: token.mint, rwaId: asset.rwaId, ticker: asset.ticker, tokenSymbol: token.symbol, issuerName: token.issuerName };
      byMint.set(token.mint, { asset, target });
      push(bySymbol, normalizeLabel(token.symbol), target);
      push(byName, normalizeLabel(token.coinId.startsWith("jupiter:") ? `${asset.name} ${token.issuerName}` : token.coinId), target);
    }
  }
  return { byMint, bySymbol, byName };
}

function position(listing: Listing, balance: HeldBalance, snapshot: LatestTokenSnapshot | undefined, now: number): Position {
  const fresh = snapshot && now - snapshot.observedAt <= MAX_SNAPSHOT_AGE_MS ? snapshot : undefined;
  const shares = rawToUiAmount(balance.amountRaw, balance.decimals, fresh?.multiplier ?? 1);
  const valueUsd = fresh ? shares * fresh.tokenPriceUsd : null;
  const comparable = fresh && fresh.gapPct !== null && fresh.driftReason !== "implausible_gap";
  const realValueUsd = valueUsd !== null && comparable ? valueUsd / (1 + fresh.gapPct! / 100) : null;
  return {
    mint: balance.mint,
    rwaId: listing.asset.rwaId,
    ticker: listing.asset.ticker,
    assetName: listing.asset.name,
    tokenSymbol: listing.target.tokenSymbol,
    issuerName: listing.target.issuerName,
    shares,
    pricePerShareUsd: fresh?.tokenPriceUsd ?? null,
    valueUsd,
    realValueUsd,
    carriedUsd: valueUsd !== null && realValueUsd !== null ? valueUsd - realValueUsd : null,
    gapPct: comparable ? fresh.gapPct : null,
    verdict: comparable ? fresh.verdict : null,
    driftReason: comparable ? fresh.driftReason : (fresh?.driftReason ?? null),
    observedAt: fresh?.observedAt ?? null,
  };
}

function impostor(balance: HeldBalance, info: HeldTokenInfo | undefined, index: RegistryIndex): Impostor | null {
  if (!info || info.isVerified) return null;
  const bySymbol = index.bySymbol.get(normalizeLabel(info.symbol));
  const byName = index.byName.get(normalizeLabel(info.name));
  const lookalikeOf = bySymbol ?? byName;
  if (!lookalikeOf) return null;
  return {
    mint: balance.mint,
    symbol: info.symbol,
    name: info.name,
    amount: rawToUiAmount(balance.amountRaw, balance.decimals),
    matchedBy: bySymbol ? "symbol" : "name",
    lookalikeOf,
  };
}

export function buildHoldings(input: {
  balances: HeldBalance[];
  index: RegistryIndex;
  snapshots: Map<string, LatestTokenSnapshot>;
  tokenInfo: Map<string, HeldTokenInfo>;
  now: number;
}): Holdings {
  const { balances, index, snapshots, tokenInfo, now } = input;
  const positions: Position[] = [];
  const impostors: Impostor[] = [];
  for (const balance of balances) {
    if (balance.amountRaw <= 0n) continue;
    const listing = index.byMint.get(balance.mint);
    if (listing) {
      positions.push(position(listing, balance, snapshots.get(balance.mint), now));
      continue;
    }
    const found = impostor(balance, tokenInfo.get(balance.mint), index);
    if (found) impostors.push(found);
  }
  positions.sort((a, b) => (b.valueUsd ?? -1) - (a.valueUsd ?? -1) || a.ticker.localeCompare(b.ticker));

  const priced = positions.filter((p) => p.valueUsd !== null);
  const compared = priced.filter((p) => p.realValueUsd !== null);
  return {
    positions,
    impostors,
    summary: {
      valueUsd: priced.reduce((sum, p) => sum + p.valueUsd!, 0),
      comparedValueUsd: compared.reduce((sum, p) => sum + p.valueUsd!, 0),
      realValueUsd: compared.reduce((sum, p) => sum + p.realValueUsd!, 0),
      carriedUsd: compared.reduce((sum, p) => sum + p.carriedUsd!, 0),
      pricedCount: priced.length,
      unpricedCount: positions.length - priced.length,
    },
  };
}

export function buildMarks(mints: readonly string[], index: RegistryIndex, snapshots: Map<string, LatestTokenSnapshot>, now: number): MarkedToken[] {
  return mints.flatMap((mint) => {
    const listing = index.byMint.get(mint);
    if (!listing) return [];
    const snapshot = snapshots.get(mint);
    const fresh = snapshot && now - snapshot.observedAt <= MAX_SNAPSHOT_AGE_MS ? snapshot : undefined;
    const comparable = fresh && fresh.gapPct !== null && fresh.driftReason !== "implausible_gap";
    return [
      {
        mint,
        rwaId: listing.asset.rwaId,
        ticker: listing.asset.ticker,
        tokenSymbol: listing.target.tokenSymbol,
        pricePerShareUsd: fresh?.tokenPriceUsd ?? null,
        gapPct: comparable ? fresh.gapPct : null,
        verdict: comparable ? fresh.verdict : null,
        observedAt: fresh?.observedAt ?? null,
      },
    ];
  });
}

export function unknownMints(balances: HeldBalance[], index: RegistryIndex, limit: number): string[] {
  return balances.filter((balance) => balance.amountRaw > 0n && !index.byMint.has(balance.mint)).slice(0, limit).map((b) => b.mint);
}
