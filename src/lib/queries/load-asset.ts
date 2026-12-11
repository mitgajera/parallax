import { cache } from "react";
import { sql } from "@/lib/db/client";
import type { SessionState } from "@/lib/domain/types";
import { getAsset, getGapHistory, type AssetSummary, type AssetTokenView, type GapPoint } from "@/lib/queries/asset";
import { liveVerdict } from "@/lib/live-verdict";
import { getMarketSessions } from "@/lib/queries/session";
import { getTokenTrace, type PriceTrace } from "@/lib/queries/trace";
import { chooseHeadlineToken } from "@/components/asset/asset-logic";

const MAX_RWA_ID_LENGTH = 128;

export interface AssetPageData {
  now: number;
  asset: AssetSummary;
  tokens: AssetTokenView[];
  history: GapPoint[];
  session: SessionState | null;
  trace: PriceTrace | null;
}

export type AssetPageResult = { status: "ok"; data: AssetPageData } | { status: "not_found" } | { status: "error" };

export const loadAssetPage = cache(async (rwaId: string): Promise<AssetPageResult> => {
  if (rwaId.length === 0 || rwaId.length > MAX_RWA_ID_LENGTH) return { status: "not_found" };
  const now = Date.now();
  try {
    const db = sql();
    const found = await getAsset(db, rwaId);
    if (!found) return { status: "not_found" };
    const headline = chooseHeadlineToken(found.tokens);
    const [history, sessions, trace] = await Promise.all([
      getGapHistory(db, rwaId, now),
      getMarketSessions(db, now).catch(() => null),
      headline
        ? getTokenTrace(db, now, { mint: headline.mint, rwaId, ticker: found.asset.ticker, symbol: headline.symbol, issuerName: headline.issuerName }).catch(() => null)
        : Promise.resolve(null),
    ]);
    const assetClass = found.asset.assetClass;
    const tokens = found.tokens.map((token) => (token.latest ? { ...token, latest: liveVerdict(token.latest, assetClass, sessions, now) } : token));
    const session = sessions ? (found.asset.assetClass === "commodity" ? sessions.commodities : sessions.equities) : null;
    return { status: "ok", data: { now, asset: found.asset, tokens, history, session, trace } };
  } catch {
    return { status: "error" };
  }
});
