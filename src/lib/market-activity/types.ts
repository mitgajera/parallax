export type PriceUnit = "share" | "token";

export type CandleInterval = "5m" | "15m" | "1h" | "4h" | "1d";

export interface TapeTrade {
  id: string;
  t: number;
  side: "buy" | "sell";
  sizeUsd: number;
  price: number | null;
  unit: PriceUnit;
  mint: string;
  symbol: string;
  issuerName: string;
  dex: string | null;
  txHash: string;
}

export interface Candle {
  t: number;
  o: number;
  h: number;
  l: number;
  c: number;
  v: number;
}

export interface ReferencePoint {
  t: number;
  price: number;
  open: boolean;
}

export interface HolderRow {
  rank: number;
  address: string;
  label: string | null;
  pct: number;
  valueUsd: number | null;
}

export interface HolderCountPoint {
  t: number;
  count: number;
}

export interface TokenRef {
  mint: string;
  symbol: string;
  issuerName: string;
}

export type Section<T> = ({ status: "ok" } & T) | { status: "unavailable" } | { status: "unsupported" };

export type TapeSection = Section<{ at: number; trades: TapeTrade[]; tokens: TokenRef[] }>;
export type CandleSection = Section<{ interval: CandleInterval; token: TokenRef; unit: PriceUnit; candles: Candle[]; perShareFrom: number | null; reference: ReferencePoint[]; referenceLabel: string | null }>;
export type HolderSection = Section<{ token: TokenRef; count: number | null; countChange: number | null; top10Pct: number | null; top: HolderRow[]; chart: HolderCountPoint[]; updatedAt: number | null }>;

export interface ActivityResponse {
  asOf: number;
  tape: TapeSection;
  holders: HolderSection;
}

export interface CandleResponse {
  asOf: number;
  candles: CandleSection;
}
