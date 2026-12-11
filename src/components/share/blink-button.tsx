"use client";

import { toast } from "@/components/app/toast";
import { blinkUrls } from "@/lib/actions/links";

export function BlinkButton({ mint, symbol, className = "btn" }: { mint: string; symbol: string; className?: string }) {
  function copy() {
    if (!navigator.clipboard) return toast("Copy is blocked in this browser");
    const { blink, action } = blinkUrls(window.location.origin, mint);
    navigator.clipboard.writeText(`${blink}\n${action}`).then(
      () => toast(`Blink for ${symbol} copied`),
      () => toast("Copy is blocked in this browser"),
    );
  }

  return (
    <button type="button" className={className} onClick={copy} aria-label={`Copy a Solana Blink to buy ${symbol}`}>
      Share as Blink
    </button>
  );
}
