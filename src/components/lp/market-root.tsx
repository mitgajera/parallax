"use client";

import { useRouter } from "next/navigation";
import { createContext, type ReactNode, useContext, useEffect, useState } from "react";
import { cn } from "@/lib/utils";

interface MarketWindow {
  open: boolean;
  nextOpenAt: number;
  nextCloseAt: number | null;
}

const MarketContext = createContext(false);
const RECHECK_MS = 30_000;

export function useMarketOpen(): boolean {
  return useContext(MarketContext);
}

function isOpenAt(market: MarketWindow, now: number): boolean {
  if (market.open) return market.nextCloseAt === null || now < market.nextCloseAt;
  return now >= market.nextOpenAt;
}

export function LandingRoot({ market, serverNow, children }: { market: MarketWindow; serverNow: number; children: ReactNode }) {
  const router = useRouter();
  const [now, setNow] = useState(serverNow);
  const open = isOpenAt(market, now);

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), RECHECK_MS);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    if (open !== market.open) router.refresh();
  }, [open, market.open, router]);

  return (
    <MarketContext value={open}>
      <div className={cn("lp", open && "open")}>{children}</div>
    </MarketContext>
  );
}
