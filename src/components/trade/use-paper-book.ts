"use client";

import { useCallback, useMemo, useSyncExternalStore } from "react";
import { PAPER_STORAGE_KEY, parsePaperBook, writePaperBook, type PaperTrade } from "./paper";

const listeners = new Set<() => void>();

function storage(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

function readRaw(): string | null {
  try {
    return storage()?.getItem(PAPER_STORAGE_KEY) ?? null;
  } catch {
    return null;
  }
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  const onStorage = (event: StorageEvent) => {
    if (event.key === PAPER_STORAGE_KEY) listener();
  };
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", onStorage);
  };
}

function serverSnapshot(): string | null {
  return null;
}

export function usePaperBook(): { trades: PaperTrade[]; save: (next: PaperTrade[]) => boolean } {
  const raw = useSyncExternalStore(subscribe, readRaw, serverSnapshot);
  const trades = useMemo(() => parsePaperBook(raw), [raw]);
  const save = useCallback((next: PaperTrade[]) => {
    const saved = writePaperBook(storage(), next);
    for (const listener of listeners) listener();
    return saved;
  }, []);
  return { trades, save };
}
