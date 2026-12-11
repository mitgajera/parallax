import { z } from "zod";

export const JOURNAL_STORAGE_KEY = "parallax.journal.v1";
export const JOURNAL_MAX_ENTRIES = 200;
export const JOURNAL_EVENT = "parallax:journal";

const entrySchema = z.object({
  signature: z.string().min(32).max(128),
  wallet: z.string().min(32).max(44),
  mint: z.string().min(32).max(44),
  side: z.enum(["buy", "sell"]),
  tokenAmount: z.number().positive().finite(),
  usdcAmount: z.number().positive().finite(),
  pricePerShareUsd: z.number().positive().finite(),
  referencePrice: z.number().positive().finite().nullable(),
  gapPct: z.number().finite().nullable(),
  entryDrift: z.boolean().optional(),
  filled: z.boolean().optional(),
  at: z.number().int().positive(),
});

export type JournalEntry = z.infer<typeof entrySchema>;

export function parseJournal(raw: string | null): JournalEntry[] {
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.flatMap((item) => {
      const result = entrySchema.safeParse(item);
      return result.success ? [result.data] : [];
    });
  } catch {
    return [];
  }
}

export function addEntry(entries: readonly JournalEntry[], entry: JournalEntry): JournalEntry[] {
  if (!entrySchema.safeParse(entry).success) return [...entries];
  const rest = entries.filter((item) => item.signature !== entry.signature);
  return [entry, ...rest].slice(0, JOURNAL_MAX_ENTRIES);
}

export function recordLiveTrade(entry: JournalEntry): boolean {
  try {
    const storage = window.localStorage;
    const next = addEntry(parseJournal(storage.getItem(JOURNAL_STORAGE_KEY)), entry);
    storage.setItem(JOURNAL_STORAGE_KEY, JSON.stringify(next));
    window.dispatchEvent(new Event(JOURNAL_EVENT));
    return true;
  } catch {
    return false;
  }
}
