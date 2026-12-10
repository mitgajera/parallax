"use client";

import Image from "next/image";
import { useState } from "react";
import { cn } from "@/lib/utils";
import { TickerAvatar } from "./ticker-avatar";

interface TokenLogoProps {
  src: string | null;
  ticker: string;
  size?: number;
  className?: string;
}

export function TokenLogo({ src, ticker, size = 36, className }: TokenLogoProps) {
  const [failed, setFailed] = useState(false);
  if (!src || failed) {
    return <TickerAvatar ticker={ticker} className={className} style={{ width: size, height: size, fontSize: Math.max(9, size * 0.3) }} />;
  }
  return (
    <Image
      src={src}
      alt=""
      width={size}
      height={size}
      unoptimized
      loading="lazy"
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={cn("shrink-0 rounded-full bg-card object-cover shadow-[0_0_0_1px_var(--border)]", className)}
      style={{ width: size, height: size }}
    />
  );
}
