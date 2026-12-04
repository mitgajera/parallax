import { cn } from "@/lib/utils";

const BLOCK = "rounded-md bg-muted motion-safe:animate-pulse";

export function TradeSkeleton() {
  return (
    <div aria-busy="true" className="flex flex-col gap-6">
      <span className="sr-only" role="status">
        Loading trade ticket
      </span>
      <div aria-hidden className="flex flex-col gap-3">
        <span className={cn(BLOCK, "h-5 w-28")} />
        <span className={cn(BLOCK, "h-9 w-56")} />
        <span className={cn(BLOCK, "h-4 w-72 max-w-full")} />
      </div>
      <div aria-hidden className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,24rem)]">
        <div className="flex flex-col gap-4 rounded-xl border bg-card p-4 sm:p-6">
          <span className={cn(BLOCK, "h-12 w-full")} />
          <span className={cn(BLOCK, "h-11 w-full")} />
          <span className={cn(BLOCK, "h-40 w-full")} />
        </div>
        <div className="flex flex-col gap-4 rounded-xl border bg-card p-4 sm:p-6">
          <span className={cn(BLOCK, "h-10 w-full")} />
          <span className={cn(BLOCK, "h-24 w-full")} />
        </div>
      </div>
    </div>
  );
}
