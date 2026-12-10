import Link from "next/link";
import { RetryButton } from "@/components/board/retry-button";
import { SessionBadge } from "@/components/session-badge";
import type { MarketSessions } from "@/lib/queries/session";
import { cn } from "@/lib/utils";

const BLOCK = "rounded-md bg-muted motion-safe:animate-pulse";

export function OpportunitiesEmpty({ sessions }: { sessions: (MarketSessions & { now: number }) | null }) {
  return (
    <div className="hatch flex flex-col items-start gap-4 rounded-xl border border-dashed px-4 py-8 sm:px-6">
      <h2 className="text-base font-semibold">No opportunities right now</h2>
      <p className="max-w-prose text-sm text-muted-foreground">
        An opportunity only exists while the real market is open and the token has enough liquidity to trade the gap after costs. US stocks
        trade 9:30 to 16:00 ET on weekdays. Gold trades nearly 24 hours a day, 5 days a week.
      </p>
      {sessions ? (
        <div className="flex flex-wrap gap-2">
          <SessionBadge market="US stocks" serverNow={sessions.now} {...sessions.equities} />
          <SessionBadge market="Gold" serverNow={sessions.now} {...sessions.commodities} />
        </div>
      ) : (
        <p className="text-xs text-muted-foreground">Market status unavailable.</p>
      )}
      <Link
        href="/"
        className="inline-flex h-10 items-center rounded-full border-0 bg-card shadow-[0_0_0_1px_var(--border)] px-4 text-sm font-medium transition-colors hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background focus-visible:outline-none"
      >
        See every gap on the board
      </Link>
    </div>
  );
}

export function OpportunitiesError() {
  return (
    <div role="alert" className="flex flex-col items-start gap-3 rounded-lg border border-destructive/40 px-4 py-6">
      <p className="text-sm font-medium text-destructive">Couldn&apos;t load opportunities</p>
      <p className="max-w-prose text-sm text-muted-foreground">The database did not respond. This is usually brief.</p>
      <RetryButton />
    </div>
  );
}

export function OpportunitiesSkeleton() {
  return (
    <div aria-busy="true" className="flex flex-col gap-4">
      <p className="sr-only" role="status">
        Loading opportunities
      </p>
      <div aria-hidden className="grid gap-4 lg:grid-cols-2">
        {Array.from({ length: 2 }, (_, index) => (
          <div key={index} className={cn("flex flex-col gap-4 panel p-4 sm:p-5", index > 0 && "hidden lg:flex")}>
            <div className="flex justify-between gap-3">
              <span className={cn(BLOCK, "h-6 w-32")} />
              <span className={cn(BLOCK, "h-6 w-44 rounded-full")} />
            </div>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              {Array.from({ length: 4 }, (_, cell) => (
                <span key={cell} className={cn(BLOCK, "h-9")} />
              ))}
            </div>
            <span className={cn(BLOCK, "h-10 w-2/3")} />
            <span className={cn(BLOCK, "h-24 w-full")} />
            <span className={cn(BLOCK, "h-32 w-full")} />
          </div>
        ))}
      </div>
    </div>
  );
}
