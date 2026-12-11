"use client";

import { useRouter } from "next/navigation";
import { useTransition } from "react";

export function MarketsRetry({ onRetry }: { onRetry?: () => void }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  return (
    <button
      type="button"
      className="btn mk-retry"
      disabled={pending}
      aria-busy={pending}
      onClick={() => startTransition(() => (onRetry ? onRetry() : router.refresh()))}
    >
      {pending ? "Retrying" : "Try again"}
    </button>
  );
}
