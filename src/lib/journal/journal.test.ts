import { describe, expect, it } from "vitest";
import { addEntry, JOURNAL_MAX_ENTRIES, parseJournal, type JournalEntry } from "./journal";

const entry = (over: Partial<JournalEntry> = {}): JournalEntry => ({
  signature: "5".repeat(88),
  wallet: "9".repeat(44),
  mint: "X".repeat(44),
  side: "buy",
  tokenAmount: 1.5,
  usdcAmount: 300,
  pricePerShareUsd: 200,
  referencePrice: 199,
  gapPct: 0.5,
  at: 1_765_000_000_000,
  ...over,
});

describe("journal", () => {
  it("drops malformed entries and bad JSON", () => {
    expect(parseJournal("not json")).toEqual([]);
    expect(parseJournal(JSON.stringify([entry(), { signature: "x" }]))).toHaveLength(1);
  });

  it("dedupes by signature, newest first, capped", () => {
    const a = entry({ signature: "a".repeat(88) });
    const b = entry({ signature: "b".repeat(88) });
    expect(addEntry(addEntry([], a), b).map((e) => e.signature[0])).toEqual(["b", "a"]);
    expect(addEntry([a], a)).toHaveLength(1);
    const many = Array.from({ length: JOURNAL_MAX_ENTRIES + 5 }, (_, i) => entry({ signature: String(i).padStart(88, "0") }));
    expect(many.reduce<JournalEntry[]>((acc, e) => addEntry(acc, e), [])).toHaveLength(JOURNAL_MAX_ENTRIES);
  });

  it("rejects invalid entries", () => {
    expect(addEntry([], entry({ tokenAmount: -1 }))).toEqual([]);
  });
});
