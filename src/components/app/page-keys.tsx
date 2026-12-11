"use client";

import { useEffect } from "react";
import { NO_KEYS, type PageKey, setPageKeys, setPricedAt } from "./stores";

export function usePageShortcuts(keys: readonly PageKey[]) {
  const signature = keys.map(([k, label]) => `${k}:${label}`).join("|");
  useEffect(() => {
    setPageKeys(keys);
    return () => setPageKeys(NO_KEYS);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [signature]);
}

export function PricedSync({ at }: { at: number | null }) {
  useEffect(() => setPricedAt(at), [at]);
  return null;
}
