import { ChevronDown } from "lucide-react";
import type { ReactNode } from "react";

export function Methodology({ summary = "How it's calculated", children }: { summary?: string; children: ReactNode }) {
  return (
    <details className="group max-w-2xl rounded-2xl bg-card shadow-[0_0_0_1px_var(--border)] open:pb-1">
      <summary className="flex h-10 cursor-pointer list-none items-center justify-between gap-2 rounded-2xl px-4 text-sm font-medium outline-none select-none hover:bg-raised focus-visible:ring-2 focus-visible:ring-ring [&::-webkit-details-marker]:hidden">
        {summary}
        <ChevronDown aria-hidden className="size-4 text-muted-foreground transition-transform duration-200 group-open:rotate-180" />
      </summary>
      <div className="flex flex-col gap-2 px-4 pt-1 pb-3 text-xs leading-relaxed text-pretty text-muted-foreground">{children}</div>
    </details>
  );
}
