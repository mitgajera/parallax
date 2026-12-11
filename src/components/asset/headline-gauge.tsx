import { RollingNumber } from "@/components/rolling-number";
import { gapChipClass } from "@/components/board/gap-readout";
import { GapGlyph } from "@/components/gap-glyph";
import { TraceChart } from "@/components/hero/trace-chart";
import { formatNyTime, formatPct, formatUsd } from "@/lib/format";
import type { AssetTokenView } from "@/lib/queries/asset";
import type { PriceTrace } from "@/lib/queries/trace";
import { cn } from "@/lib/utils";
import { verdictView } from "@/lib/verdict";
import { referenceSourceLabel } from "./asset-logic";

interface HeadlineGaugeProps {
  ticker: string;
  referenceSymbol: string | null;
  token: AssetTokenView | null;
  opensIn: string | null;
  trace: PriceTrace | null;
}

export function HeadlineGauge({ ticker, referenceSymbol, token, opensIn, trace }: HeadlineGaugeProps) {
  const latest = token?.latest ?? null;

  if (!token || !latest) {
    return (
      <section aria-label="Token vs real" className="panel hatch flex min-h-48 flex-col items-center justify-center gap-1 px-6 text-center">
        <p className="text-sm font-medium">Not recorded yet</p>
        <p className="max-w-sm text-sm text-muted-foreground">No token for this asset has a snapshot so far. The recorder samples every asset within minutes.</p>
      </section>
    );
  }

  const verdict = verdictView(latest);
  const gap = latest.gapPct;
  const colour = gap === null ? "text-muted-foreground" : gap >= 0 ? "text-premium" : "text-discount";

  return (
    <section aria-labelledby="gauge-heading" className="panel grid overflow-hidden 2xl:grid-cols-[0.8fr_1.2fr]">
      <div className="flex flex-col justify-between gap-8 p-6 sm:p-8">
        <div className="flex flex-col gap-5">
          <h2 id="gauge-heading" className="text-sm text-muted-foreground">
            {token.issuerName} <span className="num text-foreground">{token.symbol}</span>
            {gap !== null ? ", the deepest token with a reference" : ", no reference yet"}
          </h2>
          <div className="flex flex-col gap-3">
            <p className={cn("num inline-flex items-center gap-3 text-6xl font-medium tracking-[-0.04em]", colour)}>
              {gap !== null && Math.abs(gap) >= 0.005 && <GapGlyph up={gap > 0} />}
              {gap === null ? "n/a" : formatPct(gap)}
            </p>
            <p className="flex flex-wrap items-center gap-2 text-sm">
              <span className={cn("inline-flex h-7 items-center rounded-full px-3 font-medium", gapChipClass(gap, verdict))}>
                {verdict.tradable ? verdict.label : `${verdict.label}, not tradable`}
              </span>
              <span className="text-muted-foreground">
                {verdict.detail}
                {opensIn && !verdict.tradable ? ` Market opens in ${opensIn}.` : ""}
              </span>
            </p>
          </div>
        </div>
        <dl className="grid grid-cols-2 gap-4 border-t pt-6">
          <div className="flex flex-col gap-1">
            <dt className="order-2 text-xs text-muted-foreground">Token, per share</dt>
            <dd className="num order-1 text-xl font-medium"><RollingNumber value={formatUsd(latest.tokenPriceUsd)} /></dd>
          </div>
          <div className="flex flex-col gap-1">
            <dt className="order-2 text-xs text-muted-foreground">Real {referenceSymbol ?? ticker}</dt>
            <dd className="num order-1 text-xl font-medium"><RollingNumber value={formatUsd(latest.referencePrice)} /></dd>
          </div>
        </dl>
        <p className="text-xs text-pretty text-muted-foreground">
          {latest.referenceObservedAt !== null ? (
            <>
              Reference from {referenceSourceLabel(latest.referenceSource)} at <span className="num">{formatNyTime(latest.referenceObservedAt)}</span>.{" "}
            </>
          ) : (
            "No reference price recorded. "
          )}
          Token price at <span className="num">{formatNyTime(latest.observedAt)}</span>. Data by{" "}
          <a
            href="https://www.coingecko.com/en/api"
            target="_blank"
            rel="noopener noreferrer"
            className="rounded-sm font-medium text-foreground underline-offset-4 hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
          >
            CoinGecko
          </a>
          .
        </p>
      </div>
      <div className="border-t bg-raised p-6 sm:p-8 2xl:border-t-0 2xl:border-l">
        {trace ? (
          <TraceChart trace={trace} showGap={false} />
        ) : (
          <p className="text-sm text-muted-foreground">The 24 hour chart appears once this token has a few hours of priced snapshots.</p>
        )}
      </div>
    </section>
  );
}
