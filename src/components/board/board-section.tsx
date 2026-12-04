import { connection } from "next/server";
import { cache } from "react";
import { SessionBadge } from "@/components/session-badge";
import { loadBoard } from "@/lib/queries/load-board";
import { loadMarketSessions } from "@/lib/queries/session";
import { BoardExplorer } from "./board-explorer";
import { isTradable, listIssuers, paramsFromRecord, parseFilters } from "./board-model";
import { BoardEmpty, BoardError } from "./board-states";
import { GapStrip } from "./gap-strip";

type SearchParamsRecord = Record<string, string | string[] | undefined>;

const getBoard = cache(loadBoard);
const getSessions = cache(loadMarketSessions);

export async function BoardSummary() {
  await connection();
  const [board, sessions] = await Promise.all([getBoard(), getSessions()]);
  const rows = board.status === "ok" ? board.rows : null;

  return (
    <div className="flex flex-wrap items-center gap-x-6 gap-y-3 text-sm">
      {rows && (
        <>
          <p className="text-muted-foreground">
            <span className="num font-medium text-foreground">{rows.length}</span> tokens tracked
          </p>
          <p className="text-muted-foreground">
            <span className="num font-medium text-foreground">{rows.filter(isTradable).length}</span> tradable gaps now
          </p>
        </>
      )}
      {sessions ? (
        <SessionBadge market="US stocks" serverNow={sessions.now} {...sessions.equities} />
      ) : (
        <span className="text-xs text-muted-foreground">Market status unavailable</span>
      )}
    </div>
  );
}

export async function BoardBody({ searchParams }: { searchParams: Promise<SearchParamsRecord> }) {
  await connection();
  const [board, sessions, params] = await Promise.all([getBoard(), getSessions(), searchParams]);

  if (board.status === "error") return <BoardError />;
  if (board.rows.length === 0) return <BoardEmpty />;

  const issuers = listIssuers(board.rows);
  return (
    <div className="flex flex-col gap-10">
      <GapStrip rows={board.rows} equities={sessions?.equities ?? null} now={board.now} />
      <section aria-labelledby="all-tokens-heading" className="flex flex-col gap-4">
        <h2 id="all-tokens-heading" className="font-display-wide text-base font-semibold tracking-tight">
          All tokens
        </h2>
        <BoardExplorer rows={board.rows} issuers={issuers} initialFilters={parseFilters(paramsFromRecord(params), issuers)} now={board.now} />
      </section>
    </div>
  );
}
