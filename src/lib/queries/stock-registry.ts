import type { Sql } from "@/lib/db/client";

export interface StockRegistryRow {
  mint: string;
  rwa_id: string;
  ticker: string;
  symbol: string;
  issuer_name: string;
}

export async function getStockRegistryRows(db: Sql): Promise<StockRegistryRow[]> {
  return db<StockRegistryRow[]>`
    SELECT t.mint, t.rwa_id, a.ticker, t.symbol, t.issuer_name
    FROM asset_tokens t
    JOIN assets a ON a.rwa_id = t.rwa_id
    WHERE a.asset_class IN ('stock', 'etf')`;
}
