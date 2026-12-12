"use client";

import { useMemo, useSyncExternalStore } from "react";
import { readJournalRaw, subscribeJournal } from "@/components/holdings/pnl-view";
import { type JournalEntry, parseJournal } from "@/lib/journal/journal";

const noop = () => () => {};

export function useHydrated(): boolean {
  return useSyncExternalStore(
    noop,
    () => true,
    () => false,
  );
}

export function useJournal(): JournalEntry[] {
  const raw = useSyncExternalStore(subscribeJournal, readJournalRaw, () => null);
  return useMemo(() => parseJournal(raw).sort((a, b) => b.at - a.at), [raw]);
}

const WHEN = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
export const when = (ms: number) => WHEN.format(ms);
