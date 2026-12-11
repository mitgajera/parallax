"use client";

import { dur } from "@/components/app/fmt";
import { isOpenAt } from "@/components/app/market-card";
import { useNow } from "@/components/app/stores";
import type { SessionState } from "@/lib/domain/types";

export function useOpensIn(session: SessionState | null, serverNow: number): string | null {
  const now = useNow(serverNow);
  if (!session || isOpenAt(session, now)) return null;
  return dur(session.nextOpenAt - now);
}
