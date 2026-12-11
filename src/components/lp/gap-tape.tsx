import type { CSSProperties } from "react";
import Link from "next/link";
import { formatPct } from "@/lib/format";
import type { LandingData, WindowRow } from "@/lib/queries/load-landing";
import { CompanyLogo } from "./company-logo";
import "./app-window.css";

function Chips({ rows, copy }: { rows: WindowRow[]; copy?: boolean }) {
  return rows.map((row, index) => (
    <Link
      key={`${copy ? "b" : "a"}${row.rwaId}`}
      className="tc"
      prefetch={false}
      href={`/asset/${encodeURIComponent(row.rwaId)}`}
      style={{ "--dl": `-${(index * 0.4).toFixed(1)}s` } as CSSProperties}
      aria-hidden={copy || undefined}
      tabIndex={copy ? -1 : undefined}
    >
      <CompanyLogo ticker={row.ticker} image={row.image} size={30} />
      <b>{row.ticker}</b>
      <span className={row.gapPct >= 0 ? "up" : "down"}>
        {row.gapPct >= 0 ? "▲" : "▼"} {formatPct(row.gapPct)}
      </span>
    </Link>
  ));
}

export function GapTape({ data }: { data: LandingData }) {
  if (data.rows.length === 0) return null;
  return (
    <div className="wrap">
      <div className="gtape" role="region" aria-label="Live gaps">
        <div className="gtape-in">
          <Chips rows={data.rows} />
          <Chips rows={data.rows} copy />
        </div>
      </div>
    </div>
  );
}
