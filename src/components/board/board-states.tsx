import { cn } from "@/lib/utils";
import { RetryButton } from "./retry-button";

const BLOCK = "rounded-md bg-muted motion-safe:animate-pulse";
const SKELETON_ROWS = 10;

export function BoardEmpty() {
  return (
    <div className="flex flex-col items-center gap-2 rounded-lg border border-dashed px-4 py-16 text-center">
      <p className="text-sm font-medium">No snapshots yet</p>
      <p className="max-w-prose text-sm text-muted-foreground">The recorder runs every minute; check back shortly.</p>
    </div>
  );
}

export function BoardError() {
  return (
    <div role="alert" className="flex flex-col items-start gap-3 rounded-lg border border-destructive/40 px-4 py-6">
      <p className="text-sm font-medium text-destructive">Couldn&apos;t load the board</p>
      <p className="max-w-prose text-sm text-muted-foreground">The price database did not respond. This is usually brief.</p>
      <RetryButton />
    </div>
  );
}

export function SummarySkeleton() {
  return (
    <div aria-hidden className="flex flex-wrap items-center gap-3">
      <span className={cn(BLOCK, "h-5 w-32")} />
      <span className={cn(BLOCK, "h-5 w-28")} />
      <span className={cn(BLOCK, "h-7 w-56 rounded-full")} />
    </div>
  );
}

export function BoardSkeleton() {
  return (
    <div className="flex flex-col gap-8" aria-busy="true">
      <p className="sr-only" role="status">
        Loading the board
      </p>
      <div aria-hidden className="flex flex-col gap-3">
        <span className={cn(BLOCK, "h-5 w-40")} />
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
          {Array.from({ length: 5 }, (_, index) => (
            <span key={index} className={cn(BLOCK, "h-32 rounded-lg", index > 0 && "hidden sm:block", index > 1 && "sm:hidden lg:block")} />
          ))}
        </div>
      </div>
      <div aria-hidden className="flex flex-col gap-4">
        <span className={cn(BLOCK, "h-16 w-full")} />
        <span className={cn(BLOCK, "h-5 w-36")} />
        <div className="flex flex-col divide-y border-y">
          {Array.from({ length: SKELETON_ROWS }, (_, index) => (
            <div key={index} className="flex items-center justify-between gap-4 py-3">
              <span className="flex flex-col gap-1.5">
                <span className={cn(BLOCK, "h-4 w-14")} />
                <span className={cn(BLOCK, "h-3 w-32")} />
              </span>
              <span className={cn(BLOCK, "h-4 w-40")} />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
