import type { PackedSeries } from "@/components/board/gap-chart-geometry";
import { sql } from "@/lib/db/client";
import { pickSeries } from "@/lib/queries/gap-series";
import { getOpportunities } from "@/lib/queries/opportunities";
import { sharedGapSeries } from "@/lib/queries/shared-reads";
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

export async function loadGapSeries(mints: readonly string[]): Promise<Record<string, PackedSeries> | null> {
  if (mints.length === 0) return {};
  try {
    return pickSeries(await sharedGapSeries(), mints);
  } catch {
    return null;
  }
}
