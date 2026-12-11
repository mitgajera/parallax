export type TradeSide = "buy" | "sell";

export const TRADE_MIN_USD = 10;
export const TRADE_MAX_USD = 50_000;
export const LADDER_SIZES_USD = [100, 1_000, 5_000, 20_000] as const;
export const MIN_ACTIONABLE_NET_PCT = 0.1;

export interface LadderRow {
  sizeUsd: number;
  grossPct: number;
  entryCostPct: number;
  exitCostPct: number;
  netPct: number;
}

export interface Opportunity {
  mint: string;
  rwaId: string;
  ticker: string;
  assetName: string;
  tokenSymbol: string;
  issuerName: string;
  computedAt: number;
  snapshotObservedAt: number;
  session: string;
  side: "buy_token" | "sell_token";
  referenceSymbol: string;
  referencePrice: number;
  referenceObservedAt: number;
  tokenMidUsd: number;
  grossPct: number;
  ladder: LadderRow[];
  bestNetPct: number | null;
  maxSizeUsd: number | null;
  routers: string[];
}

export interface QuoteRequest {
  mint: string;
  side: TradeSide;
  sizeUsd: number;
  taker?: string;
}

export interface TradeLeg {
  mint: string;
  symbol: string;
  decimals: number;
  amountRaw: string;
  amountUi: number;
  usd: number;
}

export interface QuoteResponse {
  mint: string;
  side: TradeSide;
  sizeUsd: number;
  input: TradeLeg;
  output: TradeLeg;
  minOutput: TradeLeg | null;
  effectivePricePerShareUsd: number;
  referencePrice: number | null;
  referenceObservedAt: number | null;
  referenceSessionOpen: boolean | null;
  vsReferencePct: number | null;
  midGapPct?: number | null;
  feeBps: number;
  router: string;
  observedAt: number;
  expiresAt: number;
  order: { requestId: string; transaction: string } | null;
}

export interface ExecuteRequest {
  requestId: string;
  signedTransaction: string;
}

export interface ExecuteResponse {
  status: "Success" | "Failed";
  signature: string | null;
  error: string | null;
  inputAmountRaw?: string | null;
  outputAmountRaw?: string | null;
}

export interface TradeError {
  error: string;
}
