"use client";

import { usePathname, useRouter } from "next/navigation";
import { useEffect } from "react";

const INTERVAL_MS = 30_000;
const RETURN_MS = 5_000;
let last = Date.now();

// Trade keeps its own quote timers, and a refresh mid-signing would only add noise there.
const PAUSED = /^\/trade\//;

export function LiveRefresh() {
  const router = useRouter();
  const pathname = usePathname();

  useEffect(() => {
    if (PAUSED.test(pathname)) return;
    if (Date.now() - last > RETURN_MS) {
      last = Date.now();
      router.refresh();
    }
    const refresh = () => {
      if (document.visibilityState !== "visible" || Date.now() - last < INTERVAL_MS) return;
      last = Date.now();
      router.refresh();
    };
    const id = setInterval(refresh, 5_000);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      clearInterval(id);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [router, pathname]);

  return null;
}
