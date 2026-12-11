"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { IssuerLogo } from "@/components/app/logo";
import { Glyph } from "@/components/asset/glyphs";
import { betterIssuerFor, type BetterIssuer } from "@/lib/trade/compare";
import type { TradeSide } from "@/lib/trade/types";
import { requestCompare } from "./api";

const HINT_DEBOUNCE_MS = 900;

interface HintKey {
  rwaId: string;
  mint: string;
  side: TradeSide;
  sizeUsd: number;
}

export function tradeLink(mint: string, side: TradeSide, sizeUsd: number): string {
  return `/trade/${encodeURIComponent(mint)}?${new URLSearchParams({ side, size: String(sizeUsd) })}`;
}

export function CompareHint({ rwaId, mint, side, sizeUsd }: { rwaId: string; mint: string; side: TradeSide; sizeUsd: number | null }) {
  const [hint, setHint] = useState<{ key: HintKey; better: BetterIssuer | null } | null>(null);

  useEffect(() => {
    if (sizeUsd === null) return;
    const key = { rwaId, mint, side, sizeUsd };
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const result = await requestCompare(key, controller.signal);
        if (result.ok && result.data.side === side && result.data.sizeUsd === sizeUsd) setHint({ key, better: betterIssuerFor(result.data.rows, mint) });
      } catch {}
    }, HINT_DEBOUNCE_MS);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [rwaId, mint, side, sizeUsd]);

  const current = hint && sizeUsd !== null && hint.key.mint === mint && hint.key.side === side && hint.key.sizeUsd === sizeUsd ? hint.better : null;
  if (!current || sizeUsd === null) return null;
  const bps = current.savingsBps === null ? null : Math.round(current.savingsBps);
  return (
    <Link className="bih" href={tradeLink(current.mint, side, sizeUsd)} aria-label={`Switch to ${current.issuerName} ${current.symbol}`}>
      <IssuerLogo name={current.issuerName} size={18} />
      <span>
        {bps === null ? (
          <>
            No route here. <b>{current.issuerName}</b> has one
          </>
        ) : (
          <>
            {side === "buy" ? "Cheaper" : "Better price"} on <b>{current.issuerName}</b>: {side === "buy" ? "save" : "earn"} <b className="mono">{bps} bps</b>{side === "sell" && " more"}
          </>
        )}
      </span>
      <Glyph name="arrow" />
    </Link>
  );
}
