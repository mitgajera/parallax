"use client";

import { useSyncExternalStore } from "react";
import { COLUMNS, type ColumnKey, GROUPINGS, type Grouping, ORDERINGS, type Ordering } from "./markets-model";

export interface DisplayPrefs {
  ordering: Ordering;
  grouping: Grouping;
  compact: boolean;
  thin: boolean;
  cols: Record<ColumnKey, boolean>;
}

export const DEFAULT_DISPLAY: DisplayPrefs = {
  ordering: "liquidity",
  grouping: "none",
  compact: false,
  thin: true,
  cols: { real: true, tok: true, tok24: true, spark: true, iss: true, liq: true },
};

const KEY = "pp-display";
const listeners = new Set<() => void>();
let cachedRaw: string | null | undefined;
let cached: DisplayPrefs = DEFAULT_DISPLAY;

function parse(raw: string | null): DisplayPrefs {
  if (!raw) return DEFAULT_DISPLAY;
  try {
    const value = JSON.parse(raw) as Partial<Record<keyof DisplayPrefs | "hideThin", unknown>>;
    const cols = { ...DEFAULT_DISPLAY.cols };
    if (value.cols && typeof value.cols === "object") {
      for (const [key] of COLUMNS) {
        const on = (value.cols as Record<string, unknown>)[key];
        if (typeof on === "boolean") cols[key] = on;
      }
    }
    return {
      ordering: ORDERINGS.some(([key]) => key === value.ordering) ? (value.ordering as Ordering) : DEFAULT_DISPLAY.ordering,
      grouping: GROUPINGS.some(([key]) => key === value.grouping) ? (value.grouping as Grouping) : DEFAULT_DISPLAY.grouping,
      compact: value.compact === true,
      thin: value.hideThin !== true,
      cols,
    };
  } catch {
    return DEFAULT_DISPLAY;
  }
}

function read(): DisplayPrefs {
  let raw: string | null = null;
  try {
    raw = window.localStorage.getItem(KEY);
  } catch {}
  if (raw !== cachedRaw) {
    cachedRaw = raw;
    cached = parse(raw);
  }
  return cached;
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  const onStorage = (event: StorageEvent) => {
    if (event.key === KEY) listener();
  };
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", onStorage);
  };
}

export function setDisplay(next: DisplayPrefs) {
  try {
    const { thin, ...rest } = next;
    window.localStorage.setItem(KEY, JSON.stringify({ ...rest, hideThin: !thin }));
  } catch {}
  listeners.forEach((listener) => listener());
}

export function useDisplay(): DisplayPrefs {
  return useSyncExternalStore(subscribe, read, () => DEFAULT_DISPLAY);
}
