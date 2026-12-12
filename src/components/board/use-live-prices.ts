"use client";

import { useEffect, useMemo, useState } from "react";
import type { LivePrice } from "@/lib/live-prices/server";

export const LIVE_POLL_MS = 5_000;
export const LIVE_MAX_AGE_MS = 30_000;
export const LIVE_MAX_MINTS = 100;
export const LIVE_TIMEOUT_MS = 10_000;

interface Entry {
  price: LivePrice;
  at: number;
}

const DRIFT_REASONS = new Set(["market_closed", "pre_market", "post_market", "stale_reference", "stale_token", "implausible_gap", "foreign_session"]);

const numberOrNull = (value: unknown) => value === null || (typeof value === "number" && Number.isFinite(value));

function isLivePrice(value: unknown): value is LivePrice {
  if (typeof value !== "object" || value === null) return false;
  const v = value as Record<string, unknown>;
  return (
    numberOrNull(v.perShare) &&
    numberOrNull(v.gapPct) &&
    numberOrNull(v.referencePrice) &&
    (v.tradable === null || typeof v.tradable === "boolean") &&
    (v.driftReason === null || (typeof v.driftReason === "string" && DRIFT_REASONS.has(v.driftReason)))
  );
}

function prune(entries: ReadonlyMap<string, Entry>, now: number): ReadonlyMap<string, Entry> {
  const kept = [...entries].filter(([, entry]) => now - entry.at <= LIVE_MAX_AGE_MS);
  return kept.length === entries.size ? entries : new Map(kept);
}

export function useLivePrices(mints: readonly string[]): ReadonlyMap<string, LivePrice> {
  const key = [...new Set(mints)].slice(0, LIVE_MAX_MINTS).sort().join(",");
  const [entries, setEntries] = useState<ReadonlyMap<string, Entry>>(() => new Map());

  useEffect(() => {
    if (!key) return;
    let stopped = false;
    let inflight: AbortController | null = null;

    const tick = async () => {
      setEntries((current) => prune(current, Date.now()));
      if (document.visibilityState !== "visible" || inflight) return;
      const controller = new AbortController();
      inflight = controller;
      const timeout = window.setTimeout(() => controller.abort(), LIVE_TIMEOUT_MS);
      let fresh: [string, LivePrice][] = [];
      try {
        const response = await fetch(`/api/live-prices?mints=${key}`, { signal: controller.signal, cache: "no-store" });
        if (response.ok) {
          const body: unknown = await response.json();
          const prices = typeof body === "object" && body !== null ? (body as { prices?: unknown }).prices : null;
          if (typeof prices === "object" && prices !== null) fresh = Object.entries(prices).filter((entry): entry is [string, LivePrice] => isLivePrice(entry[1]));
        }
      } catch {
        fresh = [];
      } finally {
        window.clearTimeout(timeout);
        inflight = null;
      }
      if (stopped) return;
      const at = Date.now();
      setEntries((current) => {
        const next = new Map(prune(current, at));
        for (const [mint, price] of fresh) next.set(mint, { price, at });
        return next;
      });
    };

    const onVisibility = () => {
      if (document.visibilityState === "visible") void tick();
    };

    void tick();
    const id = window.setInterval(tick, LIVE_POLL_MS);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      stopped = true;
      inflight?.abort();
      window.clearInterval(id);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [key]);

  return useMemo(() => new Map([...entries].map(([mint, entry]) => [mint, entry.price])), [entries]);
}
