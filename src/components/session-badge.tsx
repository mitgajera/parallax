"use client";

import { useEffect, useState } from "react";
import type { ClosedReason, MarketSession } from "@/lib/domain/types";
import { formatDuration } from "@/lib/format";
import { cn } from "@/lib/utils";

interface SessionBadgeProps {
  market: string;
  session: MarketSession;
  closedReason: ClosedReason | null;
  nextOpenAt: number;
  nextCloseAt: number | null;
  serverNow: number;
  className?: string;
}

const SESSION_LABEL: Record<MarketSession, string> = {
  open: "Open",
  pre: "Pre-market",
  post: "After hours",
  closed: "Closed",
};

const REASON_LABEL: Record<ClosedReason, string> = {
  overnight: "overnight",
  weekend: "weekend",
  holiday: "holiday",
  daily_break: "daily break",
};

export function SessionBadge({ market, session, closedReason, nextOpenAt, nextCloseAt, serverNow, className }: SessionBadgeProps) {
  const [now, setNow] = useState(serverNow);

  useEffect(() => {
    const tick = () => setNow(Date.now());
    tick();
    const id = setInterval(tick, 30_000);
    return () => clearInterval(id);
  }, []);

  const open = session === "open";
  const countdown = open && nextCloseAt ? `closes in ${formatDuration(nextCloseAt - now)}` : `opens in ${formatDuration(nextOpenAt - now)}`;
  const detail = closedReason ? `${SESSION_LABEL[session]}, ${REASON_LABEL[closedReason]}` : SESSION_LABEL[session];

  return (
    <span
      className={cn(
        "inline-flex h-8 items-center gap-2 rounded-full bg-card px-3 text-xs text-muted-foreground shadow-[0_0_0_1px_var(--border)]",
        className,
      )}
    >
      <span
        aria-hidden
        className={cn("relative size-2 rounded-full", open ? "bg-live motion-safe:after:absolute motion-safe:after:inset-0 motion-safe:after:animate-ping motion-safe:after:rounded-full motion-safe:after:bg-live/60" : "border border-drift bg-transparent")}
      />
      <span className="font-medium whitespace-nowrap text-foreground">{market}</span>
      <span className="hidden whitespace-nowrap sm:inline">{detail}</span>
      <span className="sr-only sm:hidden">{detail}</span>
      <span className="num whitespace-nowrap text-muted-foreground" suppressHydrationWarning>
        {countdown}
      </span>
    </span>
  );
}
