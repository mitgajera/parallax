"use client";

import Link from "next/link";
import { useEffect, useId, useRef, useState, useSyncExternalStore } from "react";
import { TERMS_VERSION } from "@/lib/terms";
import { Icon } from "./icons";

export const TERMS_STORAGE_KEY = "parallax.terms";
const TERMS_EVENT = "parallax:terms";

let acceptedThisSession = false;
let pending: (() => void) | null = null;
let open = false;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((fn) => fn());

function readAccepted(): boolean {
  if (acceptedThisSession) return true;
  try {
    return window.localStorage.getItem(TERMS_STORAGE_KEY) === TERMS_VERSION;
  } catch {
    return false;
  }
}

function subscribeAccepted(onChange: () => void): () => void {
  window.addEventListener("storage", onChange);
  window.addEventListener(TERMS_EVENT, onChange);
  return () => {
    window.removeEventListener("storage", onChange);
    window.removeEventListener(TERMS_EVENT, onChange);
  };
}

export function useTermsAccepted(): boolean {
  return useSyncExternalStore(subscribeAccepted, readAccepted, () => false);
}

export function withTerms(action: () => void) {
  if (readAccepted()) return action();
  pending = action;
  open = true;
  emit();
}

function closeDialog(accepted: boolean) {
  const next = pending;
  pending = null;
  open = false;
  if (accepted) {
    acceptedThisSession = true;
    try {
      window.localStorage.setItem(TERMS_STORAGE_KEY, TERMS_VERSION);
    } catch {}
    window.dispatchEvent(new Event(TERMS_EVENT));
  }
  emit();
  if (accepted) next?.();
}

const subscribeOpen = (fn: () => void) => {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
};

export function TermsDialog() {
  const isOpen = useSyncExternalStore(subscribeOpen, () => open, () => false);
  const [checked, setChecked] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const returnTo = useRef<HTMLElement | null>(null);
  const checkId = useId();

  useEffect(() => {
    if (!isOpen) return;
    const active = document.activeElement;
    returnTo.current = active instanceof HTMLElement ? active : null;
    const frame = requestAnimationFrame(() => box.current?.querySelector<HTMLElement>("input")?.focus());
    return () => cancelAnimationFrame(frame);
  }, [isOpen]);

  function finish(accepted: boolean) {
    setChecked(false);
    closeDialog(accepted);
    if (!accepted) returnTo.current?.focus();
  }

  function onKey(event: React.KeyboardEvent) {
    if (event.key === "Escape") {
      event.stopPropagation();
      finish(false);
    } else if (event.key === "Tab" && box.current) {
      const items = [...box.current.querySelectorAll<HTMLElement>("a, button:not(:disabled), input")];
      const first = items[0];
      const last = items[items.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last?.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first?.focus();
      }
    }
  }

  return (
    <div className={`wm tm${isOpen ? " on" : ""}`} onClick={(e) => e.target === e.currentTarget && finish(false)} onKeyDown={onKey} inert={!isOpen}>
      <div className="wm-box" ref={box} role="dialog" aria-modal="true" aria-labelledby="tm-title">
        <div className="wm-h">
          <b id="tm-title">Before you connect</b>
          <button type="button" className="x" aria-label="Close" onClick={() => finish(false)}>
            <Icon name="close" />
          </button>
        </div>
        <ul className="tm-l">
          <li>Parallax shows data and builds swaps. It is not financial advice and never holds your funds.</li>
          <li>Every trade is signed by your own wallet and is final on Solana mainnet.</li>
          <li>Tokenized stocks can drift from the real price, especially while the market is closed, and can be thin.</li>
          <li>Live trading is not offered in the US, UK, Canada, Australia or sanctioned countries.</li>
        </ul>
        <label className="tm-c" htmlFor={checkId}>
          <input id={checkId} type="checkbox" checked={checked} onChange={(e) => setChecked(e.target.checked)} />
          <span>
            I have read the{" "}
            <Link href="/terms" target="_blank" rel="noopener">
              Terms and risks
            </Link>{" "}
            and I am not a person or resident of a restricted country.
          </span>
        </label>
        <div className="tm-a">
          <button type="button" className="btn" onClick={() => finish(false)}>
            Cancel
          </button>
          <button type="button" className="btn pri" disabled={!checked} onClick={() => finish(true)}>
            Agree and continue
          </button>
        </div>
      </div>
    </div>
  );
}
