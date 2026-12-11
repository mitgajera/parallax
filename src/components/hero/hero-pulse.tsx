import { RollingNumber } from "@/components/rolling-number";
import Link from "next/link";
import { connection } from "next/server";
import { type AssetGroup, LIQUID_GROUP_USD, groupByAsset } from "@/components/board/board-model";
import { SessionBadge } from "@/components/session-badge";
import { TokenLogo } from "@/components/token-logo";
import { formatPct } from "@/lib/format";
import { loadBoard } from "@/lib/queries/load-board";
import { loadMarketSessions } from "@/lib/queries/session";
import { cn } from "@/lib/utils";
import { verdictView } from "@/lib/verdict";

const ROWS = 6;

function pulseRows(groups: AssetGroup[]): AssetGroup[] {
  return groups
    .filter(
      (group) =>
        group.liquidityUsd >= LIQUID_GROUP_USD &&
        group.best.gapPct !== null &&
        group.best.driftReason !== "implausible_gap" &&
        group.assetClass !== "commodity",
    )
    .sort((a, b) => Math.abs(b.best.gapPct!) - Math.abs(a.best.gapPct!))
    .slice(0, ROWS);
}

export async function HeroPulse() {
  await connection();
  const [board, sessions] = await Promise.all([loadBoard(), loadMarketSessions()]);
  if (board.status !== "ok") return <p className="text-sm text-muted-foreground">Live gaps are unavailable right now.</p>;

  const rows = pulseRows(groupByAsset(board.rows));
  const scale = Math.max(1, ...rows.map((group) => Math.abs(group.best.gapPct!)));
  const open = sessions?.equities.session === "open";

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-sm font-semibold tracking-tight">Biggest gaps right now</h2>
          <p className="text-xs text-muted-foreground">
            {open ? "Market open, gaps are tradable." : "Market closed, gaps are drift from the last close."}
          </p>
        </div>
        {sessions && <SessionBadge market="US stocks" serverNow={sessions.now} {...sessions.equities} />}
      </div>

      <ol className="flex flex-col gap-1">
        {rows.map((group, index) => {
          const gap = group.best.gapPct!;
          const view = verdictView(group.best);
          const width = `${(Math.abs(gap) / scale) * 50}%`;
          const up = gap >= 0;
          return (
            <li key={group.rwaId} className="rise-in" style={{ animationDelay: `${index * 60}ms` }}>
              <Link
                href={`/asset/${encodeURIComponent(group.rwaId)}`}
                className="group grid grid-cols-[1.75rem_3.5rem_minmax(0,1fr)_4.5rem] items-center gap-3 rounded-xl px-2 py-2 transition-colors outline-none hover:bg-card focus-visible:ring-2 focus-visible:ring-ring"
              >
                <TokenLogo src={group.image} ticker={group.ticker} size={28} />
                <span className="num truncate text-sm font-medium">{group.ticker}</span>
                <span aria-hidden className="relative h-2 rounded-full bg-muted">
                  <span className="absolute top-1/2 left-1/2 h-4 w-px -translate-y-1/2 bg-foreground/25" />
                  <span
                    className={cn(
                      "grow-x absolute top-0 h-2 rounded-full",
                      up ? "left-1/2 origin-left" : "right-1/2 origin-right",
                      view.tradable ? (up ? "bg-premium" : "bg-discount") : up ? "bg-premium/45" : "bg-discount/45",
                    )}
                    style={{ width, animationDelay: `${120 + index * 60}ms` }}
                  />
                </span>
                <span className={cn("num text-right text-sm font-medium", up ? "text-premium" : "text-discount")}><RollingNumber value={formatPct(gap)} /></span>
              </Link>
            </li>
          );
        })}
      </ol>

      <div className="flex items-center justify-between px-2 text-[11px] text-muted-foreground">
        <span>Token below real price</span>
        <span>Token above real price</span>
      </div>
    </div>
  );
}
