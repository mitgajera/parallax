import { z } from "zod";

export const PAPER_STORAGE_KEY = "parallax.paper.v1";
export const PAPER_MAX_TRADES = 50;

const paperTradeSchema = z.object({
  id: z.string().min(1).max(64),
  mint: z.string().min(1).max(64),
  symbol: z.string().min(1).max(32),
  side: z.enum(["buy", "sell"]),
  sizeUsd: z.number().finite().positive(),
  entryPricePerShareUsd: z.number().finite().positive(),
  at: z.number().int().nonnegative(),
});

const paperBookSchema = z.object({
  version: z.literal(1),
  trades: z.array(z.unknown()),
});

export type PaperTrade = z.infer<typeof paperTradeSchema>;

export function parsePaperBook(raw: string | null): PaperTrade[] {
  if (!raw) return [];
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch {
    return [];
  }
  const book = paperBookSchema.safeParse(json);
  if (!book.success) return [];
  return book.data.trades.flatMap((trade) => {
    const parsed = paperTradeSchema.safeParse(trade);
    return parsed.success ? [parsed.data] : [];
  });
}

export function serializePaperBook(trades: readonly PaperTrade[]): string {
  return JSON.stringify({ version: 1, trades: trades.slice(0, PAPER_MAX_TRADES) });
}

export function addPaperTrade(trades: readonly PaperTrade[], trade: PaperTrade): PaperTrade[] {
  return [trade, ...trades].slice(0, PAPER_MAX_TRADES);
}

export function removeTradesForMint(trades: readonly PaperTrade[], mint: string): PaperTrade[] {
  return trades.filter((trade) => trade.mint !== mint);
}

export interface PaperPnl {
  pnlUsd: number;
  pnlPct: number;
}

export function paperPnl(trade: Pick<PaperTrade, "side" | "sizeUsd" | "entryPricePerShareUsd">, markPricePerShareUsd: number | null): PaperPnl | null {
  if (markPricePerShareUsd === null || !Number.isFinite(markPricePerShareUsd) || markPricePerShareUsd <= 0) return null;
  const change = markPricePerShareUsd / trade.entryPricePerShareUsd - 1;
  const pnlPct = (trade.side === "buy" ? change : -change) * 100;
  return { pnlPct, pnlUsd: (trade.sizeUsd * pnlPct) / 100 };
}

export function readPaperBook(storage: Pick<Storage, "getItem"> | null): PaperTrade[] {
  try {
    return parsePaperBook(storage?.getItem(PAPER_STORAGE_KEY) ?? null);
  } catch {
    return [];
  }
}

export function writePaperBook(storage: Pick<Storage, "setItem"> | null, trades: readonly PaperTrade[]): boolean {
  if (!storage) return false;
  try {
    storage.setItem(PAPER_STORAGE_KEY, serializePaperBook(trades));
    return true;
  } catch {
    return false;
  }
}
