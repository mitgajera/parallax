import { sql } from "@/lib/db/client";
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
