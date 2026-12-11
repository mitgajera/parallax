"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef } from "react";
import type { SessionState } from "@/lib/domain/types";
import { dur } from "./fmt";
import { useNow } from "./stores";

const WEEKEND_SPAN_MS = 65.5 * 3_600_000;

export function isOpenAt(session: SessionState, now: number): boolean {
  if (session.session === "open") return session.nextCloseAt == null || now < session.nextCloseAt;
  return now >= session.nextOpenAt;
}

export function MarketCard({ equities, serverNow }: { equities: SessionState | null; serverNow: number }) {
  const now = useNow(serverNow);
  const router = useRouter();
  const open = equities ? isOpenAt(equities, now) : false;
  const last = useRef(open);

  useEffect(() => {
    document.querySelector(".pp")?.classList.toggle("open", open);
    if (last.current !== open) {
      last.current = open;
      router.refresh();
    }
  }, [open, router]);

  if (!equities) {
    return (
      <div className="mkt">
        <div className="mkt-h">
          <span className="dot" />
          <b>Market status unavailable</b>
        </div>
      </div>
    );
  }

  const untilOpen = equities.nextOpenAt - now;
  const fill = open ? 100 : Math.max(4, 100 - (untilOpen / WEEKEND_SPAN_MS) * 100);
  return (
    <div className="mkt" role="status">
      <div className="mkt-h">
        <span className="dot" />
        <b>{open ? "NYSE open" : "NYSE closed"}</b>
      </div>
      <p>{open ? "Gaps are tradable now" : `Opens in ${dur(untilOpen)} · gaps are drifting`}</p>
      <div className="mkt-bar">
        <i style={{ width: `${fill}%` }} />
      </div>
    </div>
  );
}
