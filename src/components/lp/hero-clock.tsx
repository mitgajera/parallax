"use client";

import { useEffect, useState } from "react";
import { formatDuration } from "@/lib/format";
import { cn } from "@/lib/utils";
import { useMarketOpen } from "./market-root";

const TICK_MS = 30_000;
const SWAP_MS = 170;

export function SwapText({ text, className }: { text: string; className?: string }) {
  const [shown, setShown] = useState(text);
  const [out, setOut] = useState(false);

  useEffect(() => {
    if (text === shown) return;
    const fade = setTimeout(() => setOut(true), 0);
    const swap = setTimeout(() => {
      setShown(text);
      setOut(false);
    }, SWAP_MS);
    return () => {
      clearTimeout(fade);
      clearTimeout(swap);
    };
  }, [text, shown]);

  return <span className={cn("swap", out && "out", className)}>{shown}</span>;
}

export function HeroClock({ nextOpenAt, serverNow }: { nextOpenAt: number; serverNow: number }) {
  const open = useMarketOpen();
  const [now, setNow] = useState(serverNow);

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), TICK_MS);
    return () => clearInterval(timer);
  }, []);

  const text = open ? "NYSE open · gaps are tradable" : `NYSE closed · opens in ${formatDuration(nextOpenAt - now)} · gaps are drifting`;
  return <SwapText text={text} />;
}
