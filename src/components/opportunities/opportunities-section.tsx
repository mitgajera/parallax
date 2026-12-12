import { connection } from "next/server";
import { groupByAsset } from "@/components/board/board-model";
import { toCompany } from "@/components/board/markets-model";
import { loadBoard } from "@/lib/queries/load-board";
import { loadGapSeries, loadOpportunities } from "@/lib/queries/load-opportunities";
import { loadMarketSessions } from "@/lib/queries/session";
import { imageForAsset, imageForMint } from "@/lib/token-images";
import { sparkMints, widestDrift } from "./drift-model";
import { OpportunitiesView } from "./opportunities-view";

export async function OpportunitiesBody() {
  await connection();
  const [load, sessions, board] = await Promise.all([loadOpportunities(), loadMarketSessions(), loadBoard()]);
  const images: Record<string, string | null> = {};
  if (load.status === "ok") for (const row of load.rows) images[row.mint] = imageForMint(row.mint) ?? imageForAsset(row.rwaId);
  const drift =
    board.status === "ok"
      ? widestDrift(groupByAsset(board.rows).map(toCompany), Infinity).map((entry) => ({ ...entry, image: entry.image ?? imageForAsset(entry.rwaId) }))
      : null;
  const series = drift ? await loadGapSeries(sparkMints(drift), board.now) : null;

  return (
    <>
      <OpportunitiesView
        status={load.status}
        rows={load.status === "ok" ? load.rows : []}
        serverNow={load.now}
        equities={sessions?.equities ?? null}
        commodities={sessions?.commodities ?? null}
        drift={drift}
        series={series}
        images={images}
      />
    </>
  );
}

function SkeletonRows({ count }: { count: number }) {
  return (
    <div className="table" aria-hidden>
      <div className="th dt" />
      {Array.from({ length: count }, (_, index) => (
        <div key={index} className="dt drow">
          <span className="co">
            <span className="sk" style={{ height: 30, width: 30, borderRadius: 999, flex: "none" }} />
            <span className="sk" style={{ height: 14, width: "60%" }} />
          </span>
          <span className="sk c-real" style={{ height: 14 }} />
          <span className="sk c-tok" style={{ height: 14 }} />
          <span className="sk" style={{ height: 26 }} />
          <span className="sk c-spark" style={{ height: 26 }} />
          <span className="c-iss" />
          <span className="sk c-liq" style={{ height: 14 }} />
          <span className="sk" style={{ height: 28 }} />
        </div>
      ))}
    </div>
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
      <div className="mst" aria-hidden>
        <span className="sk" style={{ height: 16, width: 220 }} />
      </div>
      <SkeletonRows count={8} />
    </div>
  );
}
