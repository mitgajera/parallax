"use client";

import { Check, Copy } from "lucide-react";
import { useEffect, useState } from "react";
import { shortMint } from "@/lib/format";

type CopyState = "idle" | "copied" | "failed";

const RESET_AFTER_MS = 2000;

export function CopyMint({ mint }: { mint: string }) {
  const [state, setState] = useState<CopyState>("idle");

  useEffect(() => {
    if (state === "idle") return;
    const id = setTimeout(() => setState("idle"), RESET_AFTER_MS);
    return () => clearTimeout(id);
  }, [state]);

  async function copy() {
    try {
      await navigator.clipboard.writeText(mint);
      setState("copied");
    } catch {
      setState("failed");
    }
  }

  return (
    <>
      <button
        type="button"
        onClick={copy}
        aria-label={`Copy mint address ${shortMint(mint)}`}
        className="inline-flex size-10 shrink-0 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
      >
        {state === "copied" ? <Check aria-hidden className="size-4 text-brass" /> : <Copy aria-hidden className="size-4" />}
      </button>
      <span role="status" aria-live="polite" className="sr-only">
        {state === "copied" ? "Copied" : state === "failed" ? "Copy failed" : ""}
      </span>
    </>
  );
}
