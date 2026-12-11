export type AssetClass = "stock" | "etf" | "commodity";

export type MarketSession = "pre" | "open" | "post" | "closed";

export type ClosedReason = "overnight" | "weekend" | "holiday" | "daily_break";

export interface SessionState {
  session: MarketSession;
  closedReason: ClosedReason | null;
  isHalfDay: boolean;
  nextOpenAt: number;
  nextCloseAt: number | null;
  asOf: number;
}

export interface MarketHoliday {
  date: string;
  tradingHours: { open: string; close: string } | null;
}

export interface TokenListing {
  coinId: string;
  symbol: string;
  issuerId: string | null;
  issuerName: string;
  mint: string;
}

export interface Asset {
  rwaId: string;
  name: string;
  ticker: string;
  assetClass: AssetClass;
  referenceSymbol: string | null;
  tokens: TokenListing[];
}

export type ReferenceSource = "finnhub" | "jupiter" | "coingecko_rates";

export interface ReferenceQuote {
  symbol: string;
  price: number;
  open: number | null;
  previousClose: number | null;
  observedAt: number;
  source: ReferenceSource;
}

export interface ScaledUiMultiplier {
  current: number;
  next: number | null;
  nextEffectiveAt: number | null;
}

export interface TokenQuote {
  mint: string;
  pricePerShareUsd: number;
  multiplier: ScaledUiMultiplier | null;
  decimals: number;
  liquidityUsd: number | null;
  observedAt: number;
  source: "jupiter" | "coingecko";
}

export type VenueKind = "cex" | "dex";

export interface VenueTicker {
  venueId: string;
  venueName: string;
  kind: VenueKind;
  onSolana: boolean;
  coinId: string;
  mint: string | null;
  base: string;
  target: string;
  lastUsd: number;
  volumeUsd: number;
  spreadPct: number | null;
  depthUpUsd: number | null;
  depthDownUsd: number | null;
  isStale: boolean;
  isAnomaly: boolean;
  lastTradedAt: number | null;
}

export interface ExecutionQuote {
  inputMint: string;
  outputMint: string;
  inAmountRaw: string;
  outAmountRaw: string;
  minOutAmountRaw?: string | null;
  inUsd: number;
  outUsd: number;
  effectivePricePerShareUsd: number;
  feeBps: number;
  router: string;
  observedAt: number;
}

export interface LadderPoint {
  sizeUsd: number;
  effectivePricePerShareUsd: number;
}

export type DriftReason =
  | "market_closed"
  | "pre_market"
  | "post_market"
  | "stale_reference"
  | "stale_token"
  | "implausible_gap"
  | "foreign_session";

export type GapVerdict =
  | {
      kind: "premium";
      actionable: true;
      gapPct: number;
      tokenPricePerShareUsd: number;
      reference: ReferenceQuote;
    }
  | {
      kind: "drift";
      actionable: false;
      gapPct: number;
      tokenPricePerShareUsd: number;
      fairValue: number;
      reason: DriftReason;
      reference: ReferenceQuote;
    };
