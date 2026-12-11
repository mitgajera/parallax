import type { JournalEntry } from "@/lib/journal/journal";
import type { QuoteResponse, TradeLeg } from "@/lib/trade/types";

export interface FillAmounts {
  inputAmountRaw?: string | null;
  outputAmountRaw?: string | null;
}

function filledUi(leg: TradeLeg, raw: string | null | undefined): number | null {
  const quotedRaw = Number(leg.amountRaw);
  const actualRaw = raw ? Number(raw) : Number.NaN;
  if (!(quotedRaw > 0) || !(actualRaw > 0)) return null;
  return leg.amountUi * (actualRaw / quotedRaw);
}

export function journalEntry(quote: QuoteResponse, wallet: string, signature: string, at: number, fill: FillAmounts | null = null): JournalEntry {
  const input = filledUi(quote.input, fill?.inputAmountRaw);
  const output = filledUi(quote.output, fill?.outputAmountRaw);
  const filled = input !== null && output !== null;
  const inputUi = input ?? quote.input.amountUi;
  const outputUi = output ?? quote.output.amountUi;
  const [tokenAmount, usdcAmount] = quote.side === "buy" ? [outputUi, inputUi] : [inputUi, outputUi];
  const entryDrift = quote.referenceSessionOpen !== true;
  return {
    signature,
    wallet,
    mint: quote.mint,
    side: quote.side,
    tokenAmount,
    usdcAmount,
    pricePerShareUsd: usdcAmount / tokenAmount,
    referencePrice: quote.referencePrice,
    gapPct: entryDrift ? null : (quote.midGapPct ?? null),
    entryDrift,
    filled,
    at,
  };
}
