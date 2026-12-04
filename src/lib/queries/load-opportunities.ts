import { sql } from "@/lib/db/client";
import type { DriftReason } from "@/lib/domain/types";
import { getAsset } from "@/lib/queries/asset";
import { getOpportunities } from "@/lib/queries/opportunities";
import type { Opportunity } from "@/lib/trade/types";

export type OpportunitiesLoad = { status: "ok"; rows: Opportunity[]; now: number } | { status: "error"; now: number };

export async function loadOpportunities(): Promise<OpportunitiesLoad> {
  const now = Date.now();
  try {
    return { status: "ok", rows: await getOpportunities(sql(), now), now };
  } catch {
    return { status: "error", now };
  }
}

export interface TokenVerdict {
  gapPct: number | null;
  verdict: "premium" | "drift" | null;
  driftReason: DriftReason | null;
  observedAt: number;
}

export type TokenVerdictLoad = { status: "ok"; latest: TokenVerdict | null; now: number } | { status: "error"; now: number };

export async function loadTokenVerdict(rwaId: string, mint: string): Promise<TokenVerdictLoad> {
  const now = Date.now();
  try {
    const found = await getAsset(sql(), rwaId);
    const latest = found?.tokens.find((token) => token.mint === mint)?.latest ?? null;
    return {
      status: "ok",
      now,
      latest: latest && { gapPct: latest.gapPct, verdict: latest.verdict, driftReason: latest.driftReason, observedAt: latest.observedAt },
    };
  } catch {
    return { status: "error", now };
  }
}
