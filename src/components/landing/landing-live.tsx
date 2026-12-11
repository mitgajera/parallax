import { RollingNumber } from "@/components/rolling-number";
import { ArrowRight, ExternalLink, FileJson } from "lucide-react";
import Link from "next/link";
import { connection } from "next/server";
import { LIQUID_GROUP_USD, groupByAsset } from "@/components/board/board-model";
import { TokenLogo } from "@/components/token-logo";
import { sql } from "@/lib/db/client";
import { formatAgo, formatCompactUsd, formatDuration, formatPct } from "@/lib/format";
import { getLastRecordedAt } from "@/lib/queries/board";
import { loadBoard } from "@/lib/queries/load-board";
import { loadRadar } from "@/lib/queries/load-radar";
import { loadWeekendSignal } from "@/lib/queries/load-weekend";
import { loadMarketSessions } from "@/lib/queries/session";
import { cn } from "@/lib/utils";
import { commitPath } from "@/lib/weekend/commit";
import { MarketClock } from "./market-clock";
import { RadarSlider } from "./radar-slider";
import { VerifyHash } from "./verify-hash";

const NY_PARTS = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", weekday: "short", hour: "numeric", minute: "numeric", hourCycle: "h23" });
const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const OPEN_HOUR = 9.5;
const CLOSE_HOUR = 16;

async function lastRecorded(): Promise<number | null> {
  try {
    return await getLastRecordedAt(sql());
  } catch {
    return null;
  }
}

export async function ClockStrip() {
  await connection();
  const [sessions, recordedAt] = await Promise.all([loadMarketSessions(), lastRecorded()]);
  if (!sessions) return null;
  return (
    <div className="border-b bg-card/60">
      <div className="mx-auto max-w-7xl px-4 py-2 sm:px-6">
        <MarketClock
          open={sessions.equities.session === "open"}
          nextOpenAt={sessions.equities.nextOpenAt}
          nextCloseAt={sessions.equities.nextCloseAt}
          recordedAt={recordedAt}
          serverNow={sessions.now}
        />
      </div>
    </div>
  );
}

export async function LiveTape() {
  await connection();
  const [board, sessions] = await Promise.all([loadBoard(), loadMarketSessions()]);
  if (board.status !== "ok") return null;
  const open = sessions?.equities.session === "open";
  const groups = groupByAsset(board.rows)
    .filter((group) => group.liquidityUsd >= LIQUID_GROUP_USD && group.best.gapPct !== null && group.best.driftReason !== "implausible_gap")
    .sort((a, b) => b.liquidityUsd - a.liquidityUsd)
    .slice(0, 24);
  if (groups.length < 6) return null;

  const chips = (hidden: boolean) =>
    groups.map((group) => {
      const gap = group.best.gapPct!;
      return (
        <li key={`${hidden ? "b" : "a"}-${group.rwaId}`} aria-hidden={hidden || undefined}>
          <Link
            href={`/asset/${encodeURIComponent(group.rwaId)}`}
            tabIndex={hidden ? -1 : undefined}
            className="flex h-11 items-center gap-2.5 rounded-full bg-card py-1 pr-3 pl-1.5 whitespace-nowrap shadow-[0_0_0_1px_var(--border)] outline-none transition-shadow hover:shadow-[0_0_0_1px_var(--input),0_4px_12px_rgb(0_0_0/0.06)] focus-visible:ring-2 focus-visible:ring-ring"
          >
            <TokenLogo src={group.image} ticker={group.ticker} size={28} />
            <span className="num text-sm font-medium">{group.ticker}</span>
            <span
              className={cn(
                "num rounded-full px-1.5 py-0.5 text-xs font-medium",
                open && group.best.verdict === "premium" ? (gap >= 0 ? "chip-premium" : "chip-discount") : "chip-drift",
              )}
            >
              <RollingNumber value={formatPct(gap)} />
            </span>
          </Link>
        </li>
      );
    });

  return (
    <section aria-label="Live gaps across tokenized stocks" className="group/tape relative overflow-hidden py-6">
      <div aria-hidden className="pointer-events-none absolute inset-y-0 left-0 z-10 w-16 bg-gradient-to-r from-background to-transparent" />
      <div aria-hidden className="pointer-events-none absolute inset-y-0 right-0 z-10 w-16 bg-gradient-to-l from-background to-transparent" />
      <div className="tape flex w-max gap-2 motion-reduce:w-full motion-reduce:overflow-x-auto motion-reduce:px-4">
        <ul className="flex gap-2">{chips(false)}</ul>
        <ul className="flex gap-2 motion-reduce:hidden">{chips(true)}</ul>
      </div>
      <p className="mt-3 text-center text-xs text-muted-foreground">
        {open ? "Gap of each company's most liquid tradable token, live." : "Market closed. Gaps shown as drift from the last close."}
      </p>
    </section>
  );
}

function weekPosition(now: number): number {
  const parts = Object.fromEntries(NY_PARTS.formatToParts(now).map((part) => [part.type, part.value]));
  const day = DAYS.indexOf(parts.weekday);
  return Math.max(0, day) * 24 + Number(parts.hour) + Number(parts.minute) / 60;
}

export async function WeekBar() {
  await connection();
  const sessions = await loadMarketSessions();
  if (!sessions) return null;
  const position = (weekPosition(sessions.now) / 168) * 100;
  const open = sessions.equities.session === "open";

  return (
    <section aria-labelledby="week-heading" className="mx-auto flex max-w-7xl flex-col gap-8 px-4 py-20 sm:px-6">
      <div className="flex max-w-2xl flex-col gap-3">
        <p className="text-xs font-medium tracking-[0.08em] text-muted-foreground uppercase">Why sessions matter</p>
        <h2 id="week-heading" className="text-3xl leading-[1.05] font-semibold tracking-[-0.04em] text-balance sm:text-4xl">
          Tokens never close. Wall Street does.
        </h2>
        <p className="text-pretty text-muted-foreground">
          A gap only counts while the real market is open. The rest of the week, the token is drifting against the last close, and nobody can
          arbitrage it back.
        </p>
      </div>
      <div className="panel flex flex-col gap-4 p-5 sm:p-8">
        <div className="relative h-14 overflow-hidden rounded-xl bg-muted">
          <div aria-hidden className="hatch absolute inset-0" />
          {DAYS.slice(0, 5).map((day, index) => (
            <div
              key={day}
              title={`${day} 9:30 AM to 4:00 PM ET, market open, gaps are tradable`}
              className="absolute inset-y-0 bg-foreground"
              style={{ left: `${((index * 24 + OPEN_HOUR) / 168) * 100}%`, width: `${((CLOSE_HOUR - OPEN_HOUR) / 168) * 100}%` }}
            />
          ))}
          <div className="absolute inset-y-0 w-0.5 bg-premium" style={{ left: `${position}%` }}>
            <span className="num absolute top-1 left-1.5 rounded-full bg-premium px-1.5 py-0.5 text-[10px] font-medium whitespace-nowrap text-white">
              Now
            </span>
          </div>
        </div>
        <div className="grid grid-cols-7 text-[11px] text-muted-foreground">
          {DAYS.map((day) => (
            <span key={day} className="border-l border-border pl-1.5">
              {day}
            </span>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-sm">
          <span className="inline-flex items-center gap-2">
            <span aria-hidden className="size-3 rounded-sm bg-foreground" />
            Open, about 20% of the week. Gaps are tradable.
          </span>
          <span className="inline-flex items-center gap-2">
            <span aria-hidden className="hatch size-3 rounded-sm bg-muted shadow-[inset_0_0_0_1px_var(--border)]" />
            Closed, about 80%. Gaps are drift.
          </span>
          <span className="text-muted-foreground">
            Right now: <span className="font-medium text-foreground">{open ? "open, gaps count" : "closed, gaps are drift"}</span>
          </span>
        </div>
        <p className="text-xs text-muted-foreground">Regular US hours in New York time. Holidays and half days are handled live from the market calendar.</p>
      </div>
    </section>
  );
}

export async function WeekendProof() {
  await connection();
  const load = await loadWeekendSignal();
  if (load.status !== "ok") return null;
  const committed = load.weekends.find((weekend) => weekend.commit?.status === "confirmed" && weekend.commit.signature);
  const scored = load.weekends.find((weekend) => weekend.phase === "scored" && weekend.summary.scored > 0);
  if (!committed?.commit && !scored && !load.nextClosure) return null;
  const commit = committed?.commit ?? null;
  const summary = scored?.summary ?? null;

  return (
    <section aria-labelledby="proof-heading" className="mx-auto grid max-w-7xl gap-10 px-4 py-20 sm:px-6 lg:grid-cols-[1fr_1.1fr] lg:items-center">
      <div className="flex flex-col gap-5">
        <p className="text-xs font-medium tracking-[0.08em] text-muted-foreground uppercase">Onchain proof</p>
        <h2 id="proof-heading" className="text-3xl leading-[1.05] font-semibold tracking-[-0.04em] text-balance sm:text-4xl">
          We call Monday&apos;s open before the bell. On Solana.
        </h2>
        <p className="text-pretty text-muted-foreground">
          Weekend token moves imply where each stock opens. We hash every forecast and commit the hash on Solana before the market opens, then
          score it against the real open. No edits after the fact.
        </p>
        {summary && (
          <dl className="num grid grid-cols-3 gap-4 border-t pt-5">
            <div>
              <dt className="text-xs text-muted-foreground">Direction right</dt>
              <dd className="text-2xl font-medium tracking-tight">{summary.directionHitPct === null ? "n/a" : `${Math.round(summary.directionHitPct)}%`}</dd>
            </div>
            <div>
              <dt className="text-xs text-muted-foreground">Guessing &quot;up&quot;</dt>
              <dd className="text-2xl font-medium tracking-tight text-muted-foreground">
                {summary.alwaysUpHitPct === null ? "n/a" : `${Math.round(summary.alwaysUpHitPct)}%`}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-muted-foreground">Assets scored</dt>
              <dd className="text-2xl font-medium tracking-tight">{summary.scored}</dd>
            </div>
          </dl>
        )}
        <Link href="/weekend" className="group inline-flex w-fit items-center gap-1.5 text-sm font-medium underline-offset-4 hover:underline">
          See every weekend scored
          <ArrowRight aria-hidden className="size-4 transition-transform group-hover:translate-x-0.5" />
        </Link>
      </div>

      {commit && committed && (
        <div className="panel relative flex flex-col gap-5 overflow-hidden p-6 sm:p-8">
          <div aria-hidden className="absolute inset-x-0 top-0 h-1 bg-[repeating-linear-gradient(90deg,var(--border)_0_8px,transparent_8px_14px)]" />
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-xs text-muted-foreground">Forecast receipt</p>
              <p className="text-lg font-semibold tracking-tight">Weekend of {committed.closure.closeDate}</p>
            </div>
            {commit.landedBeforeOpen && (
              <span className="inline-flex h-7 items-center rounded-full bg-live/10 px-2.5 text-xs font-medium text-live">Landed before the open</span>
            )}
          </div>
          <dl className="num flex flex-col gap-3 text-sm">
            <div className="flex justify-between gap-4 border-b border-dashed pb-3">
              <dt className="text-muted-foreground">Forecasts</dt>
              <dd>{commit.count}</dd>
            </div>
            <div className="flex flex-col gap-1 border-b border-dashed pb-3">
              <dt className="text-muted-foreground">sha256 committed onchain</dt>
              <dd className="mono text-xs break-all">{commit.sha256}</dd>
            </div>
            {commit.signature && (
              <div className="flex justify-between gap-4">
                <dt className="text-muted-foreground">Solana transaction</dt>
                <dd>
                  <a
                    href={`https://solscan.io/tx/${commit.signature}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 underline-offset-4 hover:underline"
                  >
                    {commit.signature.slice(0, 6)}…{commit.signature.slice(-6)}
                    <ExternalLink aria-hidden className="size-3" />
                  </a>
                </dd>
              </div>
            )}
          </dl>
          <VerifyHash path={commitPath(committed.closure.closeDate)} expected={commit.sha256} />
          <a
            href={commitPath(committed.closure.closeDate)}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex w-fit items-center gap-1.5 text-xs text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
          >
            <FileJson aria-hidden className="size-3.5" />
            Read the raw payload
          </a>
        </div>
      )}
      {!commit && load.nextClosure && (
        <div className="panel flex flex-col gap-3 border border-dashed border-border p-6 sm:p-8">
          <p className="text-xs text-muted-foreground">Forecast receipt</p>
          <p className="text-lg font-semibold tracking-tight">This weekend&apos;s forecast locks before Monday&apos;s open.</p>
          <p className="text-sm text-pretty text-muted-foreground">
            Its sha256 and Solana transaction appear here once committed, with a button to verify the hash in your browser.
          </p>
          <p className="num text-sm">Opens in {formatDuration(load.nextClosure.openAt - load.now)}</p>
        </div>
      )}
      {commit && load.nextClosure && (
        <p className="text-xs text-muted-foreground lg:col-span-2">
          Next forecast locks before {load.nextClosure.openDate}&apos;s open, in {formatDuration(load.nextClosure.openAt - load.now)}.
        </p>
      )}
    </section>
  );
}

export async function RadarTeaser() {
  await connection();
  const radar = await loadRadar();
  if (radar.status !== "ok" || radar.curve.length < 2 || radar.loans === 0) return null;
  return (
    <section aria-labelledby="radar-heading" className="mx-auto max-w-7xl px-4 py-20 sm:px-6">
      <div className="panel grid gap-10 p-6 sm:p-10 lg:grid-cols-[0.9fr_1.1fr] lg:items-center">
        <div className="flex flex-col gap-4">
          <p className="text-xs font-medium tracking-[0.08em] text-muted-foreground uppercase">Liquidation Radar</p>
          <h2 id="radar-heading" className="text-3xl leading-[1.05] font-semibold tracking-[-0.04em] text-balance sm:text-4xl">
            If stocks open lower, these loans break.
          </h2>
          <p className="text-pretty text-muted-foreground">
            {radar.loans.toLocaleString("en-US")} Kamino loans borrow {formatCompactUsd(radar.debtUsd)} against{" "}
            {formatCompactUsd(radar.stockCollateralUsd)} of tokenized stocks. Drag to see what a gap down at the open would liquidate.
          </p>
          <p className="text-xs text-muted-foreground">Read from Solana {formatAgo(radar.fetchedAt, radar.now)}.</p>
          <Link href="/radar" className="group inline-flex w-fit items-center gap-1.5 text-sm font-medium underline-offset-4 hover:underline">
            Open the Radar
            <ArrowRight aria-hidden className="size-4 transition-transform group-hover:translate-x-0.5" />
          </Link>
        </div>
        <RadarSlider curve={radar.curve} />
      </div>
    </section>
  );
}
