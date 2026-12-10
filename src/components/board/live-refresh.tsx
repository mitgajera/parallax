"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useTransition } from "react";

const INTERVAL_MS = 60_000;

export function LiveRefresh() {
  const router = useRouter();
  const [refreshing, startTransition] = useTransition();
  const last = useRef(0);

  useEffect(() => {
    last.current = Date.now();
    const refresh = () => {
      if (document.visibilityState !== "visible" || Date.now() - last.current < INTERVAL_MS) return;
      last.current = Date.now();
      startTransition(() => router.refresh());
    };
    const id = setInterval(refresh, 5_000);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      clearInterval(id);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [router]);

  return (
    <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground" aria-live="off">
      <span aria-hidden className="relative flex size-2">
        <span className="absolute inset-0 rounded-full bg-live opacity-60 motion-safe:animate-ping" />
        <span className="relative size-2 rounded-full bg-live" />
      </span>
      {refreshing ? "Updating…" : "Live, refreshes every minute"}
    </span>
  );
}
