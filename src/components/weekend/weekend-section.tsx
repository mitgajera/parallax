import { connection } from "next/server";
import { RetryButton } from "@/components/board/retry-button";
import { formatDuration, formatPct } from "@/lib/format";
import { loadWeekendSignal } from "@/lib/queries/load-weekend";
import type { WeekendResult } from "@/lib/queries/weekend";
import { cn } from "@/lib/utils";
import { WEEKEND_LIQUID_USD, type ScoredRow } from "@/lib/weekend/model";
import { CommitProof } from "./commit-proof";
import { WeekendChart } from "./weekend-chart";
import { excludedSummary, formatClosureRange, formatClosureWindow, formatPoints } from "./weekend-format";
import { PendingTable, ScoredTable, type PendingRow } from "./weekend-tables";

const LIQUID_LABEL = `$${WEEKEND_LIQUID_USD / 1000}K`;
const BLOCK = "rounded-md bg-muted motion-safe:animate-pulse";

function Stat({ label, value, detail }: { label: string; value: string; detail: string }) {
  return (
    <div className="flex flex-col gap-1 panel px-4 py-3">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="num text-2xl font-semibold tracking-[-0.03em]">{value}</dd>
      <dd className="text-xs text-muted-foreground">{detail}</dd>
    </div>
  );
}

function Scorecard({ weekend, signing }: { weekend: WeekendResult; signing: boolean }) {
  const { summary } = weekend;
  const liquid = weekend.rows.filter((row): row is ScoredRow => row.status === "scored" && row.liquid);
  const thin = weekend.rows.filter((row): row is ScoredRow => row.status === "scored" && !row.liquid);
  const excluded = excludedSummary(weekend.rows);
  const range = formatClosureRange(weekend.closure);
  const reduction = summary.errorReductionPct;

  return (
    <section aria-labelledby="scored-heading" className="flex flex-col gap-5">
      <div className="flex flex-col gap-1">
        <h2 id="scored-heading" className="text-xl font-semibold tracking-[-0.03em]">
          {range}
        </h2>
        <p className="text-sm text-muted-foreground">
          Scored against the real opening price on {liquid.length} assets with at least {LIQUID_LABEL} of token liquidity.
        </p>
      </div>
      <CommitProof weekend={weekend} signing={signing} />
      <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat
          label="Direction right"
          value={summary.directionHitPct === null ? "n/a" : `${Math.round(summary.directionHitPct)}%`}
          detail={`${summary.directionHits} of ${summary.scored} assets. Guessing "always up" gets ${summary.alwaysUpHitPct === null ? "n/a" : `${Math.round(summary.alwaysUpHitPct)}%`}`}
        />
        <Stat label="Median error" value={formatPoints(summary.medianAbsErrorPct)} detail="Implied vs actual move, absolute" />
        <Stat
          label="Better than no-move guess"
          value={reduction === null ? "n/a" : `${reduction >= 0 ? "" : "−"}${Math.abs(Math.round(reduction))}%`}
          detail={`Mean error ${formatPoints(summary.meanAbsErrorPct)} vs ${formatPoints(summary.baselineMeanAbsErrorPct)} assuming Friday's close`}
        />
        <Stat label="Assets scored" value={String(summary.scored)} detail={`${liquid.length + thin.length} including thin liquidity`} />
      </dl>
      {liquid.length > 0 && (
        <div className="panel p-4 sm:p-5">
          <h3 className="mb-3 text-sm font-medium">Implied vs actual Monday move</h3>
          <WeekendChart
            points={liquid.map((row) => ({
              ticker: row.ticker,
              implied: row.impliedMovePct,
              actual: row.actualMovePct,
              error: row.errorPct,
              hit: row.directionCorrect,
            }))}
          />
        </div>
      )}
      {liquid.length > 0 && <ScoredTable rows={liquid} caption={`Weekend Signal results, ${range}`} />}
      {thin.length > 0 && (
        <details className="group rounded-xl border">
          <summary className="cursor-pointer rounded-xl px-4 py-3 text-sm font-medium focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none">
            {thin.length} more with under {LIQUID_LABEL} liquidity (not counted in the score)
          </summary>
          <div className="p-3 pt-0">
            <ScoredTable rows={thin} caption={`Thin liquidity results, ${range}`} />
          </div>
        </details>
      )}
      {excluded && <p className="text-xs text-muted-foreground">{excluded}</p>}
    </section>
  );
}

function LiveForecast({ weekend, now, signing }: { weekend: WeekendResult; now: number; signing: boolean }) {
  const pending = weekend.rows.filter((row): row is PendingRow => row.status === "pending");
  const liquid = pending.filter((row) => row.liquid);
  const shown = (liquid.length > 0 ? liquid : pending).slice(0, 25);
  const awaiting = weekend.phase === "awaiting_open";
  const movers = [...liquid].sort((a, b) => Math.abs(b.impliedMovePct) - Math.abs(a.impliedMovePct)).slice(0, 3);

  return (
    <section aria-labelledby="live-heading" className="flex flex-col gap-4 panel ring-2 ring-primary p-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="live-heading" className="text-xl font-semibold tracking-[-0.03em]">
          {awaiting ? "Market open, scoring soon" : "Live: implied Monday open"}
        </h2>
        <span className="num rounded-full border px-3 py-1 text-xs text-muted-foreground">
          {awaiting ? "Waiting for opening quotes" : `Opens in ${formatDuration(weekend.closure.openAt - now)}`}
        </span>
      </div>
      <p className="max-w-prose text-sm text-muted-foreground">
        {awaiting
          ? "The forecast below is locked. It is scored as soon as the first opening quotes arrive."
          : "Tokens are still trading. Each implied open is Friday's close scaled by the token's move since then, and it updates as the recorder runs."}
        {movers.length > 0 && (
          <>
            {" "}
            Biggest implied moves:{" "}
            {movers.map((row, index) => (
              <span key={row.mint} className="num text-foreground">
                {row.ticker} {formatPct(row.impliedMovePct)}
                {index < movers.length - 1 ? ", " : "."}
              </span>
            ))}
          </>
        )}
      </p>
      <CommitProof weekend={weekend} signing={signing} />
      {shown.length > 0 ? (
        <PendingTable rows={shown} now={now} caption="Implied Monday open by asset" />
      ) : (
        <p className="text-sm text-muted-foreground">No token has moved since Friday&apos;s close yet.</p>
      )}
    </section>
  );
}

function History({ weekends }: { weekends: WeekendResult[] }) {
  return (
    <section aria-labelledby="history-heading" className="flex flex-col gap-3">
      <h2 id="history-heading" className="text-base font-semibold">
        Track record
      </h2>
      <div className="overflow-x-auto rounded-xl border">
        <table className="num w-full text-sm">
          <thead className="border-b bg-muted/40 text-xs text-muted-foreground">
            <tr>
              <th scope="col" className="px-3 py-2 text-left font-medium">
                Weekend
              </th>
              <th scope="col" className="px-3 py-2 text-right font-medium">
                Direction right
              </th>
              <th scope="col" className="px-3 py-2 text-right font-medium">
                Median error
              </th>
              <th scope="col" className="px-3 py-2 text-right font-medium">
                Assets
              </th>
            </tr>
          </thead>
          <tbody className="divide-y">
            {weekends.map((weekend) => (
              <tr key={weekend.closure.closeDate}>
                <th scope="row" className="px-3 py-2 text-left font-normal">
                  {formatClosureRange(weekend.closure)}
                </th>
                <td className="px-3 py-2 text-right">
                  {weekend.summary.directionHitPct === null ? "n/a" : `${Math.round(weekend.summary.directionHitPct)}%`}
                </td>
                <td className="px-3 py-2 text-right">{formatPoints(weekend.summary.medianAbsErrorPct)}</td>
                <td className="px-3 py-2 text-right">{weekend.summary.scored}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

export async function WeekendBody() {
  await connection();
  const load = await loadWeekendSignal();

  if (load.status === "error") {
    return (
      <div role="alert" className="flex flex-col items-start gap-3 rounded-lg border border-destructive/40 px-4 py-6">
        <p className="text-sm font-medium text-destructive">Couldn&apos;t load the Weekend Signal</p>
        <p className="max-w-prose text-sm text-muted-foreground">The database did not respond. This is usually brief.</p>
        <RetryButton />
      </div>
    );
  }

  const signing = Boolean(process.env.FORECAST_SIGNER_SECRET?.trim());
  const open = load.weekends.find((weekend) => weekend.phase !== "scored");
  const scored = load.weekends.filter((weekend) => weekend.phase === "scored");
  const [latest] = scored;

  return (
    <div className="flex flex-col gap-10">
      {open ? (
        <LiveForecast weekend={open} now={load.now} signing={signing} />
      ) : (
        load.nextClosure && (
          <div className="hatch flex flex-col gap-1 rounded-xl border border-dashed px-4 py-4 sm:px-5">
            <p className="text-sm font-medium">Next forecast window</p>
            <p className="num text-sm text-muted-foreground">
              {formatClosureWindow(load.nextClosure)}. The live forecast appears here once the market closes, in{" "}
              {formatDuration(load.nextClosure.closeAt - load.now)}.
            </p>
          </div>
        )
      )}
      {latest ? (
        <Scorecard weekend={latest} signing={signing} />
      ) : (
        !open && <p className="text-sm text-muted-foreground">No weekend has been scored yet. The first score lands after the next Monday open.</p>
      )}
      {scored.length > 1 && <History weekends={scored} />}
    </div>
  );
}

export function WeekendSkeleton() {
  return (
    <div aria-busy="true" className="flex flex-col gap-6">
      <p className="sr-only" role="status">
        Loading the Weekend Signal
      </p>
      <span aria-hidden className={cn(BLOCK, "h-16 w-full")} />
      <span aria-hidden className={cn(BLOCK, "h-7 w-72")} />
      <div aria-hidden className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {Array.from({ length: 4 }, (_, index) => (
          <span key={index} className={cn(BLOCK, "h-24")} />
        ))}
      </div>
      <span aria-hidden className={cn(BLOCK, "h-80 w-full")} />
    </div>
  );
}
