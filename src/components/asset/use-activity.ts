"use client";

import { useCallback, useEffect, useState } from "react";
import type { ActivityResponse } from "@/lib/market-activity/types";

export const ACTIVITY_POLL_MS = 30_000;
const UNAVAILABLE = "Market activity is unavailable right now.";

export type ActivityState = { status: "loading" } | { status: "error"; message: string } | { status: "ok"; data: ActivityResponse; stale: boolean };

type FetchResult = { ok: true; data: ActivityResponse } | { ok: false; message: string } | null;

function isActivity(body: unknown): body is ActivityResponse {
  const b = body as ActivityResponse | null;
  return !!b && typeof b.asOf === "number" && !!b.tape && !!b.candles && !!b.holders;
}

async function fetchActivity(rwaId: string, signal: AbortSignal): Promise<FetchResult> {
  try {
    const res = await fetch(`/api/activity/${encodeURIComponent(rwaId)}`, { signal });
    const body: unknown = await res.json().catch(() => null);
    if (res.ok && isActivity(body)) return { ok: true, data: body };
    return { ok: false, message: res.status === 429 ? "Refreshing too fast. Trying again shortly." : UNAVAILABLE };
  } catch (error) {
    return (error as Error).name === "AbortError" ? null : { ok: false, message: UNAVAILABLE };
  }
}

export function useActivity(rwaId: string): { state: ActivityState; retry: () => void } {
  const [state, setState] = useState<ActivityState>({ status: "loading" });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let controller: AbortController | null = null;
    let last = 0;
    const run = () => {
      controller?.abort();
      const current = new AbortController();
      controller = current;
      last = Date.now();
      void fetchActivity(rwaId, current.signal).then((result) => {
        if (!result || current.signal.aborted) return;
        if (result.ok) setState({ status: "ok", data: result.data, stale: false });
        else setState((prev) => (prev.status === "ok" ? { ...prev, stale: true } : { status: "error", message: result.message }));
      });
    };
    const tick = () => {
      if (document.visibilityState === "visible" && Date.now() - last >= ACTIVITY_POLL_MS) run();
    };
    run();
    const id = setInterval(tick, 5_000);
    document.addEventListener("visibilitychange", tick);
    return () => {
      clearInterval(id);
      document.removeEventListener("visibilitychange", tick);
      controller?.abort();
    };
  }, [rwaId, attempt]);

  const retry = useCallback(() => {
    setState({ status: "loading" });
    setAttempt((n) => n + 1);
  }, []);

  return { state, retry };
}
