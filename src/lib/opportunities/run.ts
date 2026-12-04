import type { Sql } from "@/lib/db/client";
import { acquireLease, getState, releaseLease, setState } from "@/lib/db/repo";
import type { Asset, MarketHoliday } from "@/lib/domain/types";
import { sessionFor } from "@/lib/session";
import type { JupiterClient, LadderResult } from "@/lib/sources/jupiter/client";
import { LADDER_SIZES_USD, MIN_ACTIONABLE_NET_PCT } from "@/lib/trade/types";
import { CANDIDATE_WINDOW_MS, orderForRun, pruneLastComputed, selectCandidates, staleCutoff, summarizeEdge } from "./plan";
import { deleteOpportunity, loadLatestSnapshots, pruneOpportunities, upsertOpportunity } from "./repo";

export const EDGES_LEASE_NAME = "edges";
export const EDGES_LEASE_TTL_MS = 90_000;
export const EDGES_TIME_BUDGET_MS = 40_000;
export const LAST_COMPUTED_KEY = "edges_last_computed";

export interface EdgesDeps {
  db: Sql;
  registry: Asset[];
  jupiter: Pick<JupiterClient, "getPrices" | "buildLadder">;
  holder: string;
  clock?: () => number;
  timeBudgetMs?: number;
}

export type EdgesResult =
  | { status: "locked" }
  | {
      status: "ok";
      candidates: number;
      attempted: number;
      stored: number;
      dropped: number;
      pruned: number;
      upstreamErrors: number;
      budgetExhausted: boolean;
    };

export async function runEdges(deps: EdgesDeps, now: number): Promise<EdgesResult> {
  const { db } = deps;
  const clock = deps.clock ?? Date.now;
  const clockStart = clock();
  const budget = deps.timeBudgetMs ?? EDGES_TIME_BUDGET_MS;
  if (!(await acquireLease(db, EDGES_LEASE_NAME, deps.holder, EDGES_LEASE_TTL_MS, now))) return { status: "locked" };

  try {
    const assets = new Map(deps.registry.map((asset) => [asset.rwaId, asset]));
    const verifiedMints = new Set(deps.registry.flatMap((asset) => asset.tokens.map((token) => token.mint)));
    const holidays = (await getState<{ holidays: MarketHoliday[] }>(db, "holidays"))?.holidays ?? [];
    const openByClass = new Map<string, boolean>();
    const isMarketOpen = (rwaId: string) => {
      const asset = assets.get(rwaId);
      if (!asset) return false;
      if (!openByClass.has(asset.assetClass)) {
        openByClass.set(asset.assetClass, sessionFor(asset.assetClass, now, holidays).session === "open");
      }
      return openByClass.get(asset.assetClass)!;
    };

    const snapshots = await loadLatestSnapshots(db, now - CANDIDATE_WINDOW_MS);
    const ranked = selectCandidates({ snapshots, verifiedMints, isMarketOpen, now });
    const lastComputed = pruneLastComputed((await getState<Record<string, number>>(db, LAST_COMPUTED_KEY)) ?? {}, ranked);
    const pruned = await pruneOpportunities(
      db,
      ranked.map((candidate) => candidate.mint),
      staleCutoff(now),
    );

    let attempted = 0;
    let stored = 0;
    let dropped = 0;
    let upstreamErrors = 0;
    let budgetExhausted = false;

    const ordered = orderForRun(ranked, lastComputed);
    if (ordered.length > 0) {
      const prices = await deps.jupiter.getPrices(
        ordered.map((candidate) => candidate.mint),
        now,
      );
      for (const candidate of ordered) {
        if (clock() - clockStart >= budget) {
          budgetExhausted = true;
          break;
        }
        attempted++;
        lastComputed[candidate.mint] = now;
        const price = prices.get(candidate.mint);
        if (!price) {
          dropped += await deleteOpportunity(db, candidate.mint);
          continue;
        }

        const ladderRequest = {
          tokenMint: candidate.mint,
          tokenDecimals: price.token.decimals,
          tokenMultiplier: price.token.multiplier,
          tokenPricePerShareUsd: price.token.pricePerShareUsd,
          sizesUsd: [...LADDER_SIZES_USD],
          now,
        };
        let buy: LadderResult;
        let sell: LadderResult;
        try {
          buy = await deps.jupiter.buildLadder({ ...ladderRequest, side: "buy" });
          sell = await deps.jupiter.buildLadder({ ...ladderRequest, side: "sell" });
        } catch {
          upstreamErrors++;
          break;
        }

        const summary = summarizeEdge({
          referencePrice: candidate.referencePrice,
          buyLadder: buy.points,
          sellLadder: sell.points,
          sizesUsd: LADDER_SIZES_USD,
          minNetPct: MIN_ACTIONABLE_NET_PCT,
        });
        if (!summary) {
          dropped += await deleteOpportunity(db, candidate.mint);
          continue;
        }

        await upsertOpportunity(db, {
          mint: candidate.mint,
          rwaId: candidate.rwaId,
          computedAt: now + (clock() - clockStart),
          snapshotObservedAt: candidate.snapshotObservedAt,
          session: "open",
          side: summary.side,
          referenceSymbol: candidate.referenceSymbol,
          referencePrice: candidate.referencePrice,
          referenceObservedAt: candidate.referenceObservedAt,
          tokenMidUsd: summary.tokenMidUsd,
          grossPct: summary.grossPct,
          ladder: summary.ladder,
          bestNetPct: summary.bestNetPct,
          maxSizeUsd: summary.maxSizeUsd,
          routers: [...new Set([...buy.routers, ...sell.routers])].sort(),
        });
        stored++;
      }
    }

    await setState(db, LAST_COMPUTED_KEY, lastComputed);
    return { status: "ok", candidates: ranked.length, attempted, stored, dropped, pruned, upstreamErrors, budgetExhausted };
  } finally {
    await releaseLease(db, EDGES_LEASE_NAME, deps.holder);
  }
}
