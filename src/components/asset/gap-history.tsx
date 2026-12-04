import { ASSET_HISTORY_HOURS, type AssetTokenView, type GapPoint } from "@/lib/queries/asset";
import { GapHistoryChart } from "./gap-history-chart";
import { axisTicks, chartWindow, hasEnoughHistory, historySummary, pivotHistory, sessionShadingRanges } from "./history-logic";

interface GapHistoryProps {
  history: GapPoint[];
  tokens: AssetTokenView[];
  now: number;
}

export function GapHistory({ history, tokens, now }: GapHistoryProps) {
  const recorded = new Set(history.map((point) => point.mint));
  const series = tokens.filter((token) => recorded.has(token.mint)).map((token) => ({ mint: token.mint, issuerName: token.issuerName }));
  const enough = hasEnoughHistory(history) && series.length > 0;
  const { from, to, stepHours } = chartWindow(history, now);
  const ranges = sessionShadingRanges(history);

  return (
    <section aria-labelledby="history-heading" className="flex flex-col gap-4 rounded-xl border bg-card p-4 sm:p-6">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="history-heading" className="font-medium">
          Gap history
        </h2>
        <p className="text-xs text-muted-foreground">Up to {ASSET_HISTORY_HOURS} hours, times in ET</p>
      </div>
      {enough ? (
        <>
          <p className="sr-only">{historySummary(history, series, ranges.length)}</p>
          <GapHistoryChart
            rows={pivotHistory(history, series.map((item) => item.mint))}
            series={series}
            ranges={ranges}
            from={from}
            to={to}
            ticks={axisTicks(from, to, stepHours)}
          />
        </>
      ) : (
        <div className="hairline-grid flex min-h-64 flex-col items-center justify-center gap-1 rounded-lg border border-dashed px-6 text-center sm:min-h-72">
          <p className="text-sm font-medium">Not enough history yet</p>
          <p className="max-w-sm text-sm text-muted-foreground">History builds as the recorder runs. First points appear within minutes.</p>
        </div>
      )}
    </section>
  );
}
