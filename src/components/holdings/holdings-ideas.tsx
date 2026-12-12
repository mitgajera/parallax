import Link from "next/link";
import { connection } from "next/server";
import { GapPill, usd } from "@/components/app/fmt";
import { Logo } from "@/components/app/logo";
import { Roll } from "@/components/app/roll";
import { liquidRows } from "@/lib/landing/model";
import { loadBoard } from "@/lib/queries/load-board";

const IDEAS = 5;

function Head() {
  return (
    <div className="ih">
      <span>Most liquid now</span>
      <span>Trade opens in paper mode</span>
    </div>
  );
}

export async function HoldingsIdeas() {
  await connection();
  const board = await loadBoard();
  const rows = board.status === "ok" ? liquidRows(board.rows).slice(0, IDEAS) : [];

  if (board.status === "error" || rows.length === 0) {
    return (
      <div className="ideas">
        <Head />
        <p className="inote">{board.status === "error" ? "Market data is unavailable right now." : "No liquid markets right now."}</p>
      </div>
    );
  }

  return (
    <div className="ideas">
      <Head />
      <div className="ir ihr" aria-hidden>
        <span>Company</span>
        <span className="r c-real">Real</span>
        <span className="r c-tok">Token</span>
        <span className="r">Gap</span>
        <span />
      </div>
      <ul aria-label="Most liquid tokenized stocks">
        {rows.map((row) => (
          <li key={row.rwaId} className="ir">
            <Link className="co" href={`/asset/${encodeURIComponent(row.rwaId)}`}>
              <Logo ticker={row.ticker} image={`/api/logo/${encodeURIComponent(row.mint)}`} size={28} />
              <span className="nm">
                <b>{row.name}</b>
                <em>{row.ticker}</em>
              </span>
            </Link>
            <span className="r mono c-real">
              <Roll value={usd(row.realPrice)} />
            </span>
            <span className="r mono tokc c-tok">
              <Roll value={usd(row.tokenPrice)} />
            </span>
            <span className="r gap">
              <GapPill gap={row.gapPct} tradable={row.tradable} />
              <em className={row.tradable ? "live" : undefined}>{row.tradable ? "tradable" : "drift"}</em>
            </span>
            <Link className="go" href={`/trade/${encodeURIComponent(row.mint)}`} aria-label={`Trade ${row.ticker}`}>
              Trade
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function HoldingsIdeasSkeleton() {
  return (
    <div className="ideas" aria-hidden>
      <Head />
      <ul>
        {Array.from({ length: IDEAS }, (_, k) => (
          <li key={k} className="skrow">
            <span className="skel" style={{ width: 28, height: 28, borderRadius: 8 }} />
            <span className="skel" style={{ width: "30%", height: 14 }} />
            <span className="skel" style={{ width: 80, height: 22, marginLeft: "auto" }} />
          </li>
        ))}
      </ul>
    </div>
  );
}
