"use client";

import { AlertCircle } from "lucide-react";
import Link from "next/link";

const ACTION_CLASS =
  "inline-flex h-10 items-center rounded-lg px-4 text-sm font-medium transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background focus-visible:outline-none";

export default function OpportunitiesErrorBoundary({ retry }: { error: unknown; retry: () => void }) {
  return (
    <div className="mx-auto w-full max-w-7xl px-4 py-6 sm:px-6 sm:py-8">
      <div role="alert" className="flex flex-col items-start gap-3 rounded-xl border border-destructive/30 bg-card p-6">
        <div className="flex items-center gap-2 text-destructive">
          <AlertCircle aria-hidden className="size-4" />
          <h1 className="text-sm font-medium">Opportunities failed to render</h1>
        </div>
        <p className="text-sm text-muted-foreground">Something went wrong while drawing the page. Try again, or go back to the board.</p>
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={() => retry()} className={`${ACTION_CLASS} bg-primary text-primary-foreground hover:bg-primary/85`}>
            Try again
          </button>
          <Link href="/" className={`${ACTION_CLASS} border hover:bg-muted`}>
            Back to the board
          </Link>
        </div>
      </div>
    </div>
  );
}
