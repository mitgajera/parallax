import { cn } from "@/lib/utils";

const LINEUP_PLACEHOLDERS = 3;

function Block({ className }: { className: string }) {
  return <div className={cn("animate-pulse rounded-md bg-muted motion-reduce:animate-none", className)} />;
}

export function AssetSkeleton() {
  return (
    <div aria-busy="true" className="flex flex-col gap-6">
      <span className="sr-only" role="status">
        Loading asset
      </span>
      <div aria-hidden className="flex flex-col gap-4">
        <Block className="h-10 w-20" />
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div className="flex flex-col gap-2">
            <Block className="h-12 w-56" />
            <Block className="h-5 w-40" />
          </div>
          <Block className="h-7 w-56 rounded-full" />
        </div>
      </div>
      <div aria-hidden className="flex flex-col gap-4 rounded-xl border bg-card p-4 sm:p-6">
        <Block className="h-5 w-32" />
        <Block className="aspect-[4/1] w-full rounded-full" />
        <Block className="h-5 w-3/4" />
        <Block className="h-4 w-1/2" />
      </div>
      <div aria-hidden className="flex flex-col gap-3">
        <Block className="h-5 w-32" />
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {Array.from({ length: LINEUP_PLACEHOLDERS }, (_, index) => (
            <div key={index} className="flex flex-col gap-4 rounded-xl border bg-card p-4">
              <Block className="h-10 w-1/2" />
              <Block className="aspect-[320/86] w-full" />
              <Block className="h-20 w-full" />
            </div>
          ))}
        </div>
      </div>
      <div aria-hidden className="flex flex-col gap-4 rounded-xl border bg-card p-4 sm:p-6">
        <Block className="h-5 w-32" />
        <Block className="h-64 w-full sm:h-72" />
      </div>
    </div>
  );
}
