"use client";

import Link from "next/link";
import { useEffect, useId, useRef, useState } from "react";
import { useTermsAccepted } from "@/components/app/terms-dialog";
import { toast } from "@/components/app/toast";
import { usePaperBook } from "@/components/trade/use-paper-book";
import { clearWatchlist, useWatchlist } from "@/components/watchlist";
import { JOURNAL_EVENT, JOURNAL_STORAGE_KEY } from "@/lib/journal/journal";
import { TERMS_VERSION } from "@/lib/terms";
import { Card, SkelLines } from "./card";
import { useHydrated, useJournal } from "./use-local";

type Part = "watchlist" | "paper" | "journal";

function clearJournal() {
  window.localStorage.removeItem(JOURNAL_STORAGE_KEY);
  window.dispatchEvent(new Event(JOURNAL_EVENT));
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

export function DeviceCard() {
  const hydrated = useHydrated();
  const accepted = useTermsAccepted();
  const { items } = useWatchlist();
  const { trades, save } = usePaperBook();
  const journal = useJournal();
  const [picked, setPicked] = useState<Set<Part>>(new Set());
  const [confirming, setConfirming] = useState(false);
  const confirmId = useId();
  const cancelRef = useRef<HTMLButtonElement>(null);
  const clearRef = useRef<HTMLButtonElement>(null);
  const wasConfirming = useRef(false);

  useEffect(() => {
    if (confirming) cancelRef.current?.focus();
    else if (wasConfirming.current) clearRef.current?.focus();
    wasConfirming.current = confirming;
  }, [confirming]);

  const parts: { key: Part; label: string; detail: string; count: number }[] = [
    { key: "watchlist", label: "Watchlist", detail: plural(items.size, "starred company", "starred companies"), count: items.size },
    { key: "paper", label: "Paper trades", detail: plural(trades.length, "simulated trade", "simulated trades"), count: trades.length },
    { key: "journal", label: "Live trade journal", detail: `${plural(journal.length, "record", "records")}, used for P&L on Holdings`, count: journal.length },
  ];
  const chosen = parts.filter((p) => picked.has(p.key) && p.count > 0);

  const toggle = (key: Part) => {
    setConfirming(false);
    setPicked((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const clear = () => {
    try {
      if (picked.has("watchlist")) clearWatchlist();
      if (picked.has("paper")) save([]);
      if (picked.has("journal")) clearJournal();
      toast("Cleared from this device");
    } catch {
      toast("Could not clear, storage is blocked");
    }
    setPicked(new Set());
    setConfirming(false);
  };

  return (
    <Card title="Preferences and legal" className="pf-wide">
      {!hydrated ? (
        <SkelLines n={3} />
      ) : (
        <div className="pf-dev">
          <div className="pf-terms">
            <span className={`pf-status ${accepted ? "ok" : "off"}`}>
              <i aria-hidden />
              {accepted ? "Terms accepted" : "Terms not accepted yet"}
            </span>
            <p>
              {accepted ? (
                <>
                  Version <span className="mono">{TERMS_VERSION}</span>, stored in this browser only.
                </>
              ) : (
                "You will be asked before connecting a wallet. Acceptance is stored in this browser only."
              )}{" "}
              <Link href="/terms">Read the terms and risks</Link>
            </p>
          </div>
          <fieldset className="pf-clear">
            <legend>Clear data on this device</legend>
            <p className="pf-note">Only this browser&apos;s storage. Nothing onchain changes, your wallet and its trades on Solana are not affected.</p>
            {parts.map((p) => (
              <label key={p.key} className={p.count === 0 ? "none" : undefined}>
                <input type="checkbox" checked={picked.has(p.key)} disabled={p.count === 0} onChange={() => toggle(p.key)} />
                <span>
                  <b>{p.label}</b>
                  <em>{p.detail}</em>
                </span>
              </label>
            ))}
            {confirming && chosen.length > 0 ? (
              <div className="pf-confirm" role="alertdialog" aria-labelledby={confirmId}>
                <p id={confirmId}>
                  This permanently removes {chosen.map((p) => p.detail.split(",")[0]).join(", ")} from this browser.
                  {picked.has("journal") && " P&L for past live trades will no longer show on Holdings."} It cannot be undone.
                </p>
                <div className="pf-btns">
                  <button ref={cancelRef} type="button" className="btn" onClick={() => setConfirming(false)}>
                    Cancel
                  </button>
                  <button type="button" className="btn danger" onClick={clear}>
                    Yes, clear
                  </button>
                </div>
              </div>
            ) : (
              <div className="pf-btns">
                <button ref={clearRef} type="button" className="btn" disabled={chosen.length === 0} onClick={() => setConfirming(true)}>
                  Clear selected
                </button>
              </div>
            )}
          </fieldset>
        </div>
      )}
    </Card>
  );
}
