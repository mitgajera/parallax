import type { Sql } from "@/lib/db/client";
import { getState } from "@/lib/db/repo";
import type { MarketHoliday, SessionState } from "@/lib/domain/types";
import { getBoardSnapshot } from "@/lib/queries/board-snapshot";
import { sessionFor } from "@/lib/session";

export interface MarketSessions {
  equities: SessionState;
  commodities: SessionState;
}

export function sessionsAt(holidays: MarketHoliday[], now: number): MarketSessions {
  return {
    equities: sessionFor("stock", now, holidays),
    commodities: sessionFor("commodity", now, holidays),
  };
}

export async function getMarketSessions(db: Sql, now: number): Promise<MarketSessions> {
  const cached = await getState<{ holidays: MarketHoliday[] }>(db, "holidays");
  return sessionsAt(cached?.holidays ?? [], now);
}

export async function loadMarketSessions(): Promise<(MarketSessions & { now: number }) | null> {
  const now = Date.now();
  try {
    const { holidays } = await getBoardSnapshot();
    return { now, ...sessionsAt(holidays, now) };
  } catch {
    return null;
  }
}
