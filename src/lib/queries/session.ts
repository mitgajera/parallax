import { sql, type Sql } from "@/lib/db/client";
import { getState } from "@/lib/db/repo";
import type { MarketHoliday, SessionState } from "@/lib/domain/types";
import { sessionFor } from "@/lib/session";

export interface MarketSessions {
  equities: SessionState;
  commodities: SessionState;
}

export async function getMarketSessions(db: Sql, now: number): Promise<MarketSessions> {
  const cached = await getState<{ holidays: MarketHoliday[] }>(db, "holidays");
  const holidays = cached?.holidays ?? [];
  return {
    equities: sessionFor("stock", now, holidays),
    commodities: sessionFor("commodity", now, holidays),
  };
}

export async function loadMarketSessions(): Promise<(MarketSessions & { now: number }) | null> {
  const now = Date.now();
  try {
    return { now, ...(await getMarketSessions(sql(), now)) };
  } catch {
    return null;
  }
}
