"use client";

import { useEffect, useState } from "react";
import { formatDuration } from "@/lib/format";
import { cn } from "@/lib/utils";

interface MarketClockProps {
  open: boolean;
  nextOpenAt: number;
  nextCloseAt: number | null;
  recordedAt: number | null;
  serverNow: number;
}

function ago(ms: number): string {
  const seconds = Math.max(0, Math.round(ms / 1000));
  if (seconds < 60) return `${seconds}s`;
  return formatDuration(ms);
}

export function MarketClock({ open, nextOpenAt, nextCloseAt, recordedAt, serverNow }: MarketClockProps) {
  const [now, setNow] = useState(serverNow);

  useEffect(() => {
    const offset = serverNow - Date.now();
    const id = setInterval(() => setNow(Date.now() + offset), 1000);
    return () => clearInterval(id);
  }, [serverNow]);

  const countdown = open && nextCloseAt ? `closes in ${formatDuration(nextCloseAt - now)}` : `opens in ${formatDuration(nextOpenAt - now)}`;

  return (
    <p className="num flex flex-wrap items-center justify-center gap-x-3 gap-y-1 text-xs text-muted-foreground" suppressHydrationWarning>
      <span className="inline-flex items-center gap-2 font-medium text-foreground">
        <span aria-hidden className="relative flex size-2">
          {open && <span className="absolute inset-0 rounded-full bg-live opacity-60 motion-safe:animate-ping" />}
          <span className={cn("relative size-2 rounded-full", open ? "bg-live" : "border border-drift")} />
        </span>
        US stocks {open ? "open" : "closed"}
      </span>
      <span aria-hidden>·</span>
      <span>{countdown}</span>
      {open ? null : (
        <>
          <span aria-hidden>·</span>
          <span>gaps are drift until then</span>
        </>
      )}
      {recordedAt !== null && (
        <>
          <span aria-hidden>·</span>
          <span>priced {ago(now - recordedAt)} ago</span>
        </>
      )}
    </p>
  );
}
