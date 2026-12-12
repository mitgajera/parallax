"use client";

import Link from "next/link";
import { useAssetLookup } from "@/components/app/asset-index";
import { Logo } from "@/components/app/logo";
import { useWatchlist } from "@/components/watchlist";
import { Card, Empty, SkelLines } from "./card";
import { useHydrated } from "./use-local";

const SHOWN = 16;

export function WatchlistCard() {
  const hydrated = useHydrated();
  const { items } = useWatchlist();
  const { byId } = useAssetLookup();
  const ids = [...items];

  return (
    <Card title="Watchlist" link={["Open in Markets", "/markets?view=watchlist"]}>
      {!hydrated ? (
        <SkelLines n={2} />
      ) : ids.length === 0 ? (
        <Empty>
          No starred companies in this browser. Star one on <Link href="/markets">Markets</Link> to keep it here.
        </Empty>
      ) : (
        <>
          <p className="pf-note">
            <b className="mono">{ids.length}</b> starred on this device
          </p>
          <ul className="pf-chips">
            {ids.slice(0, SHOWN).map((id) => {
              const ref = byId.get(id);
              return (
                <li key={id}>
                  <Link href={`/asset/${encodeURIComponent(id)}`} title={ref?.name ?? id}>
                    {ref && <Logo ticker={ref.ticker} image={ref.mint ? `/api/logo/${encodeURIComponent(ref.mint)}` : null} size={20} />}
                    <span>{ref?.ticker ?? id}</span>
                  </Link>
                </li>
              );
            })}
            {ids.length > SHOWN && (
              <li>
                <Link href="/markets?view=watchlist" className="more">
                  +{ids.length - SHOWN} more
                </Link>
              </li>
            )}
          </ul>
        </>
      )}
    </Card>
  );
}
