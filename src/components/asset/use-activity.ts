"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { intervalSpec } from "@/lib/market-activity/intervals";
import type { ActivityResponse, CandleInterval, CandleResponse } from "@/lib/market-activity/types";
import { type CandleState, EMPTY_CANDLES, freshTrades, nextCandleState } from "./activity-logic";

export const ACTIVITY_POLL_MS = 15_000;
const UNAVAILABLE = "Market activity is unavailable right now.";

export type ActivityState =
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "ok"; data: ActivityResponse; stale: boolean; fresh: ReadonlySet<string> };

type FetchResult<T> = { ok: true; data: T } | { ok: false; message: string } | null;

function isActivity(body: unknown): body is ActivityResponse {
  const b = body as ActivityResponse | null;
  return !!b && typeof b.asOf === "number" && !!b.tape && !!b.holders;
}

function isCandles(body: unknown): body is CandleResponse {
  const b = body as CandleResponse | null;
  return !!b && typeof b.asOf === "number" && !!b.candles;
}

async function fetchJson<T>(url: string, guard: (body: unknown) => body is T, signal: AbortSignal): Promise<FetchResult<T>> {
  try {
    const res = await fetch(url, { signal });
    const body: unknown = await res.json().catch(() => null);
    if (res.ok && guard(body)) return { ok: true, data: body };
    return { ok: false, message: res.status === 429 ? "Refreshing too fast. Trying again shortly." : UNAVAILABLE };
  } catch (error) {
    return (error as Error).name === "AbortError" ? null : { ok: false, message: UNAVAILABLE };
  }
}

function usePolling(run: (signal: AbortSignal) => Promise<void>, everyMs: number, key: string) {
  const latest = useRef(run);
  useEffect(() => {
    latest.current = run;
  });
  useEffect(() => {
    let controller: AbortController | null = null;
    let last = 0;
    const go = () => {
      controller?.abort();
      controller = new AbortController();
      last = Date.now();
      void latest.current(controller.signal);
    };
    const tick = () => {
      if (document.visibilityState === "visible" && Date.now() - last >= everyMs) go();
    };
    go();
    const id = setInterval(tick, 1_000);
    document.addEventListener("visibilitychange", tick);
    return () => {
      clearInterval(id);
      document.removeEventListener("visibilitychange", tick);
      controller?.abort();
    };
  }, [key, everyMs]);
}

export function useActivity(rwaId: string): { state: ActivityState; retry: () => void } {
  const [state, setState] = useState<ActivityState>({ status: "loading" });
  const [attempt, setAttempt] = useState(0);

  usePolling(
    async (signal) => {
      const result = await fetchJson(`/api/activity/${encodeURIComponent(rwaId)}`, isActivity, signal);
      if (!result || signal.aborted) return;
      if (result.ok)
        setState((prev) => ({
          status: "ok",
          data: result.data,
          stale: false,
          fresh: freshTrades(prev.status === "ok" ? prev.data.tape : null, result.data.tape),
        }));
      else setState((prev) => (prev.status === "ok" ? { ...prev, stale: true, fresh: new Set() } : { status: "error", message: result.message }));
    },
    ACTIVITY_POLL_MS,
    `${rwaId}:${attempt}`,
  );

  const retry = useCallback(() => {
    setState({ status: "loading" });
    setAttempt((n) => n + 1);
  }, []);

  return { state, retry };
}

export function useCandles(rwaId: string, interval: CandleInterval): { state: CandleState; retry: () => void } {
  const [state, setState] = useState<CandleState>(EMPTY_CANDLES);
  const [attempt, setAttempt] = useState(0);
  const everyMs = Math.max(60_000, intervalSpec(interval)?.ttlMs ?? 60_000);

  usePolling(
    async (signal) => {
      const url = `/api/activity/${encodeURIComponent(rwaId)}/candles?interval=${encodeURIComponent(interval)}`;
      const result = await fetchJson(url, isCandles, signal);
      if (!result || signal.aborted) return;
      const at = Date.now();
      setState((prev) => nextCandleState(prev, interval, result.ok ? result.data.candles : null, at));
    },
    everyMs,
    `${rwaId}:${interval}:${attempt}`,
  );

  const retry = useCallback(() => setAttempt((n) => n + 1), []);
  return { state, retry };
}
