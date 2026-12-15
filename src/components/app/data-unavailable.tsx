"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";

const RETRY_SECONDS = 20;

export function DataUnavailable({
  title = "Live data is taking a short break",
  detail = "Our price database isn't responding right now. Your data is safe, and this page retries on its own.",
  className = "empty",
}: {
  title?: string;
  detail?: string;
  className?: string;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [left, setLeft] = useState(RETRY_SECONDS);

  const retry = () => {
    setLeft(RETRY_SECONDS);
    startTransition(() => router.refresh());
  };

  useEffect(() => {
    if (pending) return;
    const timer = setTimeout(() => {
      if (left > 1) setLeft(left - 1);
      else retry();
    }, 1000);
    return () => clearTimeout(timer);
  });

  return (
    <div className={className} role="alert">
      <b>{title}</b>
      <span>{detail}</span>
      <div className="du-actions">
        <button type="button" className="btn" onClick={retry} disabled={pending} aria-busy={pending}>
          {pending ? "Retrying" : "Try again"}
        </button>
        <span className="du-count" aria-live="off">
          {pending ? "Checking now" : `Retrying in ${left}s`}
        </span>
      </div>
    </div>
  );
}
