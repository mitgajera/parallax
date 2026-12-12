"use client";

import { useCallback, useSyncExternalStore } from "react";

const KEY = "parallax:watchlist";
const EVENT = "parallax:watchlist";
const MAX_ITEMS = 200;
const EMPTY: ReadonlySet<string> = new Set();

let cachedRaw: string | null = null;
let cachedSet: ReadonlySet<string> = EMPTY;

function read(): ReadonlySet<string> {
  const raw = window.localStorage.getItem(KEY);
  if (raw === cachedRaw) return cachedSet;
  cachedRaw = raw;
  try {
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    cachedSet = new Set(Array.isArray(parsed) ? parsed.filter((item): item is string => typeof item === "string").slice(0, MAX_ITEMS) : []);
  } catch {
    cachedSet = EMPTY;
  }
  return cachedSet;
}

function subscribe(onChange: () => void): () => void {
  const onStorage = (event: StorageEvent) => {
    if (event.key === KEY) onChange();
  };
  window.addEventListener("storage", onStorage);
  window.addEventListener(EVENT, onChange);
  return () => {
    window.removeEventListener("storage", onStorage);
    window.removeEventListener(EVENT, onChange);
  };
}

export function clearWatchlist() {
  window.localStorage.removeItem(KEY);
  window.dispatchEvent(new Event(EVENT));
}

export function useWatchlist() {
  const items = useSyncExternalStore(subscribe, read, () => EMPTY);
  const toggle = useCallback((id: string) => {
    const next = new Set(read());
    if (next.has(id)) next.delete(id);
    else next.add(id);
    window.localStorage.setItem(KEY, JSON.stringify([...next].slice(0, MAX_ITEMS)));
    window.dispatchEvent(new Event(EVENT));
  }, []);
  return { items, toggle };
}
