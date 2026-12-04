import type { VenueTicker } from "@/lib/domain/types";
import type { RwaTicker } from "./client";

const EVM_ADDRESS = /^0x[0-9a-f]{40}/i;
const LONG_ADDRESS = /^[0-9a-z]{32,}$/i;

export function isContractAddress(value: string): boolean {
  return EVM_ADDRESS.test(value) || LONG_ADDRESS.test(value);
}

interface MintEntry {
  mint: string;
  coinId: string;
}

function buildMintIndex(solanaMints: Map<string, string>): Map<string, MintEntry | null> {
  const index = new Map<string, MintEntry | null>();
  for (const [mint, coinId] of solanaMints) {
    const key = mint.toUpperCase();
    // CoinGecko upper-cases DEX contract addresses; two base58 mints colliding case-insensitively are treated as unknown.
    index.set(key, index.has(key) ? null : { mint, coinId });
  }
  return index;
}

function parseTime(value: string | null | undefined): number | null {
  if (!value) return null;
  const ms = Date.parse(value);
  return Number.isFinite(ms) ? ms : null;
}

const finiteOrNull = (value: number | null | undefined) =>
  typeof value === "number" && Number.isFinite(value) ? value : null;

export function normalizeTickers(rawTickers: RwaTicker[], solanaMints: Map<string, string>): VenueTicker[] {
  const index = buildMintIndex(solanaMints);
  const result: VenueTicker[] = [];
  for (const raw of rawTickers) {
    const lastUsd = finiteOrNull(raw.converted_last.usd);
    if (lastUsd === null) continue;
    const baseMatch = index.get(raw.base.toUpperCase()) ?? null;
    const match = baseMatch ?? index.get(raw.target.toUpperCase()) ?? null;
    const coinId = baseMatch?.coinId ?? raw.coin_id ?? match?.coinId ?? null;
    if (!coinId) continue;
    result.push({
      venueId: raw.market.identifier,
      venueName: raw.market.name,
      kind: isContractAddress(raw.base) || isContractAddress(raw.target) ? "dex" : "cex",
      onSolana: match !== null,
      coinId,
      mint: match?.mint ?? null,
      base: raw.base,
      target: raw.target,
      lastUsd,
      volumeUsd: finiteOrNull(raw.converted_volume.usd) ?? 0,
      spreadPct: finiteOrNull(raw.bid_ask_spread_percentage),
      depthUpUsd: finiteOrNull(raw.cost_to_move_up_usd),
      depthDownUsd: finiteOrNull(raw.cost_to_move_down_usd),
      isStale: raw.is_stale === true,
      isAnomaly: raw.is_anomaly === true,
      lastTradedAt: parseTime(raw.last_traded_at),
    });
  }
  return result;
}
