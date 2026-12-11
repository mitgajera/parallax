"use client";

import { Roll } from "@/components/app/roll";
import { GapRollPill } from "@/components/asset/asset-actions";
import { briefVerdict } from "@/components/asset/asset-logic";
import { Glyph } from "@/components/asset/glyphs";
import { useOpensIn } from "@/components/asset/use-opens-in";
import type { SessionState } from "@/lib/domain/types";
import type { TradeToken } from "./trade-data";

interface DriftNoteProps {
  latest: TradeToken["latest"];
  available: boolean;
  preIpo: boolean;
  session: SessionState | null;
  now: number;
  marketName: string;
}

export function DriftNote({ latest, available, preIpo, session, now, marketName }: DriftNoteProps) {
  const opensIn = useOpensIn(session, now);
  if (!available) {
    return (
      <div className="dnote" role="note">
        <Glyph name="info" />
        <b>Market status unavailable</b>
        <span>Could not check whether this gap is live. Treat the quote as a plain swap.</span>
      </div>
    );
  }
  if (!latest) {
    return (
      <div className="dnote" role="note">
        <Glyph name="info" />
        <b>No snapshot yet</b>
        <span>No measured gap</span>
      </div>
    );
  }
  if (latest.gapPct === null) {
    return (
      <div className="dnote" role="note">
        <Glyph name="info" />
        <b>No reference</b>
        <span>{preIpo ? "Pre-IPO, no listed share, so no gap" : "No real price, so no gap"}</span>
      </div>
    );
  }
  const view = briefVerdict(latest);
  if (view.tradable) return null;
  return (
    <div className="dnote" role="note">
      <Glyph name="clock" />
      <b>{view.label}, not tradable</b>
      <GapRollPill gap={latest.gapPct} tradable={false} />
      <span>
        {view.detail}
        {opensIn && (
          <span className="opens">
            {" "}
            · {marketName} opens in <Roll className="mono" value={opensIn} />
          </span>
        )}
      </span>
    </div>
  );
}
