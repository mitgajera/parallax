import { connection } from "next/server";
import { loadBoard } from "@/lib/queries/load-board";
import type { BoardRow } from "@/lib/queries/board";
import { loadOpportunities } from "@/lib/queries/load-opportunities";
import { loadMarketSessions } from "@/lib/queries/session";
import { imageForAsset, imageForMint } from "@/lib/token-images";
import { verdictView } from "@/lib/verdict";
import { type DriftEntry, OpportunitiesView } from "./opportunities-view";

const LIQUID_GROUP_USD = 25_000;
const DRIFT_LIMIT = 6;

function widestDrift(rows: readonly BoardRow[]): DriftEntry[] {
  const byAsset = new Map<string, BoardRow[]>();
  for (const row of rows) byAsset.set(row.rwaId, [...(byAsset.get(row.rwaId) ?? []), row]);
  const entries: DriftEntry[] = [];
  for (const list of byAsset.values()) {
    const tokens = [...list].sort((a, b) => (b.liquidityUsd ?? -1) - (a.liquidityUsd ?? -1));
    const tradable = tokens.filter((t) => verdictView(t).tradable && t.gapPct !== null).sort((a, b) => Math.abs(b.gapPct!) - Math.abs(a.gapPct!));
    const best = tradable[0] ?? tokens[0];
    const liquidityUsd = tokens.reduce((sum, t) => sum + (t.liquidityUsd ?? 0), 0);
    const gapPct = best.driftReason === "implausible_gap" || best.listedAs ? null : best.gapPct;
    if (liquidityUsd < LIQUID_GROUP_USD || gapPct === null) continue;
    entries.push({
      rwaId: best.rwaId,
      name: best.assetName,
      ticker: best.ticker,
      image: tokens.find((t) => t.image)?.image ?? imageForAsset(best.rwaId),
      liquidityUsd,
      gapPct,
      tradable: tradable.length > 0,
    });
  }
  return entries.sort((a, b) => Math.abs(b.gapPct) - Math.abs(a.gapPct)).slice(0, DRIFT_LIMIT);
}

export async function OpportunitiesBody() {
  await connection();
  const [load, sessions, board] = await Promise.all([loadOpportunities(), loadMarketSessions(), loadBoard()]);
  const images: Record<string, string | null> = {};
  if (load.status === "ok") for (const row of load.rows) images[row.mint] = imageForMint(row.mint) ?? imageForAsset(row.rwaId);

  return (
    <OpportunitiesView
      status={load.status}
      rows={load.status === "ok" ? load.rows : []}
      serverNow={load.now}
      equities={sessions?.equities ?? null}
      commodities={sessions?.commodities ?? null}
      drift={board.status === "ok" ? widestDrift(board.rows) : []}
      images={images}
    />
  );
}

export function OpportunitiesSkeleton() {
  return (
    <div aria-busy="true">
      <p className="sr" role="status">
        Loading opportunities
      </p>
      <section className="kpis" aria-hidden>
        {Array.from({ length: 4 }, (_, index) => (
          <div className="kpi" key={index}>
            <span className="sk" style={{ height: 12, width: 110 }} />
            <span className="sk" style={{ height: 26, width: 90, marginTop: 6 }} />
            <span className="sk" style={{ height: 12, width: 130, marginTop: 6 }} />
          </div>
        ))}
      </section>
      <div className="bar" aria-hidden>
        <span className="sk" style={{ height: 36, width: 260 }} />
      </div>
      <div className="table" aria-hidden>
        {Array.from({ length: 4 }, (_, index) => (
          <div key={index} style={{ padding: "14px 16px", borderTop: index ? "1px solid var(--hair)" : 0 }}>
            <span className="sk" style={{ height: 28 }} />
          </div>
        ))}
      </div>
    </div>
  );
}
