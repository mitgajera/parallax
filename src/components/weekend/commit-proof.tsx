import { ExternalLink, FileJson, Lock, ShieldCheck, TriangleAlert } from "lucide-react";
import type { ReactNode } from "react";
import type { WeekendResult } from "@/lib/queries/weekend";
import { commitPath, lockAtFor } from "@/lib/weekend/commit";
import { formatNyDay } from "./weekend-format";

const NY_TIME = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });

const LINK =
  "inline-flex items-center gap-1.5 whitespace-nowrap rounded-md font-medium text-foreground underline-offset-4 hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none";

function shortHash(value: string): string {
  return `${value.slice(0, 8)}…${value.slice(-6)}`;
}

function Note({ icon, children }: { icon: "lock" | "warn"; children: ReactNode }) {
  const Icon = icon === "lock" ? Lock : TriangleAlert;
  return (
    <p className="flex items-start gap-2 rounded-xl bg-raised px-3 py-2.5 text-xs text-muted-foreground">
      <Icon aria-hidden className="mt-0.5 size-3.5 shrink-0" />
      <span>{children}</span>
    </p>
  );
}

function ProofLinks({ signature, closeDate }: { signature: string | null; closeDate: string }) {
  return (
    <span className="flex shrink-0 items-center gap-4">
      {signature && (
        <a href={`https://solscan.io/tx/${signature}`} target="_blank" rel="noopener noreferrer" className={LINK}>
          Memo on Solscan
          <ExternalLink aria-hidden className="size-3" />
        </a>
      )}
      <a href={commitPath(closeDate)} target="_blank" rel="noopener noreferrer" className={LINK}>
        <FileJson aria-hidden className="size-3.5" />
        Payload
      </a>
    </span>
  );
}

export function CommitProof({ weekend, signing }: { weekend: WeekendResult; signing: boolean }) {
  const { commit, closure, phase, rows } = weekend;
  const live = phase === "live";

  if (!commit) {
    if (!live || !signing) return null;
    const lockAt = lockAtFor(closure);
    return (
      <Note icon="lock">
        This forecast locks {formatNyDay(lockAt)} at {NY_TIME.format(lockAt)} ET, 15 minutes before the open. Its SHA-256 hash is then
        written to Solana in a memo, so the score can only use what was committed.
      </Note>
    );
  }

  const confirmed = commit.status === "confirmed";
  if (confirmed && commit.landedBeforeOpen === false) {
    return (
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <Note icon="warn">The memo landed after the open, so it does not count as a forecast. This weekend is scored from recorded prices.</Note>
        <ProofLinks signature={commit.signature} closeDate={closure.closeDate} />
      </div>
    );
  }
  if (!confirmed || commit.landedBeforeOpen === null) {
    if (live) {
      return (
        <Note icon="lock">
          {commit.status === "failed"
            ? "Locked, but the onchain commit has not confirmed yet. It retries until shortly before the open."
            : "Locked. Writing the forecast hash to Solana now."}
        </Note>
      );
    }
    return <Note icon="warn">The onchain commit was not confirmed before the open, so this weekend is scored from recorded prices.</Note>;
  }

  const scored = rows.filter((row) => row.status === "scored" && row.liquid).length;
  return (
    <div className="flex flex-col gap-2 rounded-xl bg-live/[0.07] px-4 py-3 text-xs shadow-[inset_0_0_0_1px_color-mix(in_oklab,var(--live)_25%,transparent)] sm:flex-row sm:items-center sm:justify-between">
      <p className="flex items-start gap-2 text-muted-foreground">
        <ShieldCheck aria-hidden className="mt-0.5 size-4 shrink-0 text-live" />
        <span>
          <span className="font-medium text-foreground">Committed onchain before the open.</span> {commit.count} forecasts locked at{" "}
          {NY_TIME.format(commit.lockAt)} ET, hash <span className="num text-foreground">{shortHash(commit.sha256)}</span> in a Solana memo.
          {phase === "scored" && ` ${scored} of ${commit.count} scored on the committed move.`}
        </span>
      </p>
      <span className="pl-6 sm:pl-0">
        <ProofLinks signature={commit.signature} closeDate={closure.closeDate} />
      </span>
    </div>
  );
}
