"use client";

import { Check, ShieldCheck, X } from "lucide-react";
import { useState } from "react";
import { cn } from "@/lib/utils";

type State = { status: "idle" } | { status: "checking"; shown: string } | { status: "done"; computed: string; match: boolean } | { status: "error" };

async function digestHex(text: string): Promise<string> {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(bytes)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

export function VerifyHash({ path, expected }: { path: string; expected: string }) {
  const [state, setState] = useState<State>({ status: "idle" });

  async function verify() {
    setState({ status: "checking", shown: "" });
    try {
      const response = await fetch(path, { cache: "no-store" });
      if (!response.ok) throw new Error(String(response.status));
      const computed = await digestHex(await response.text());
      const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      if (!reduce) {
        for (let i = 4; i < computed.length; i += 4) {
          setState({ status: "checking", shown: computed.slice(0, i) });
          await new Promise((resolve) => setTimeout(resolve, 18));
        }
      }
      setState({ status: "done", computed, match: computed === expected });
    } catch {
      setState({ status: "error" });
    }
  }

  const shown = state.status === "checking" ? state.shown : state.status === "done" ? state.computed : "";

  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={verify}
          disabled={state.status === "checking"}
          className="inline-flex h-10 items-center gap-2 rounded-full bg-foreground px-4 text-sm font-medium text-background outline-none transition-[transform,opacity] hover:opacity-90 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 active:scale-[0.98] disabled:opacity-60"
        >
          <ShieldCheck aria-hidden className="size-4" />
          {state.status === "done" ? "Verify again" : "Verify it yourself"}
        </button>
        {state.status === "done" && (
          <span
            className={cn(
              "pop inline-flex h-7 items-center gap-1 rounded-full px-2.5 text-xs font-medium",
              state.match ? "bg-live/10 text-live" : "bg-premium/10 text-premium",
            )}
          >
            {state.match ? <Check aria-hidden className="size-3.5" /> : <X aria-hidden className="size-3.5" />}
            {state.match ? "Match. The payload is unchanged." : "Mismatch"}
          </span>
        )}
        {state.status === "error" && <span className="text-xs text-muted-foreground">Could not fetch the payload. Try again.</span>}
      </div>
      <p className="mono min-h-4 text-[11px] break-all text-muted-foreground" aria-live="polite">
        {shown && (
          <>
            Your browser computed sha256: <span className="text-foreground">{shown}</span>
          </>
        )}
      </p>
    </div>
  );
}
