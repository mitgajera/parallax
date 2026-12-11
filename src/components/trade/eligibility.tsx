"use client";

import { useId, useSyncExternalStore } from "react";
import { Glyph } from "@/components/asset/glyphs";
import type { Eligibility } from "@/lib/geo";

export const ELIGIBILITY_STORAGE_KEY = "parallax.eligibility.v1";
const ELIGIBILITY_EVENT = "parallax:eligibility";
const CONFIRMED = "confirmed";

let confirmedThisSession = false;

function readConfirmed(): boolean {
  if (confirmedThisSession) return true;
  try {
    return window.localStorage.getItem(ELIGIBILITY_STORAGE_KEY) === CONFIRMED;
  } catch {
    return false;
  }
}

function subscribe(onChange: () => void): () => void {
  window.addEventListener("storage", onChange);
  window.addEventListener(ELIGIBILITY_EVENT, onChange);
  return () => {
    window.removeEventListener("storage", onChange);
    window.removeEventListener(ELIGIBILITY_EVENT, onChange);
  };
}

export function useEligibilityConfirmed(): boolean {
  return useSyncExternalStore(subscribe, readConfirmed, () => false);
}

function confirmEligibility() {
  confirmedThisSession = true;
  try {
    window.localStorage.setItem(ELIGIBILITY_STORAGE_KEY, CONFIRMED);
  } catch {}
  window.dispatchEvent(new Event(ELIGIBILITY_EVENT));
}

export function RegionNotice({ eligibility, id }: { eligibility: Extract<Eligibility, { status: "restricted" }>; id?: string }) {
  return (
    <p className="warn geo" id={id}>
      <Glyph name="warn" />
      <span>
        Live trading is not available in your region ({eligibility.country}). Paper mode works for everyone.
      </span>
    </p>
  );
}

export function EligibilityConfirm() {
  const id = useId();
  return (
    <div className="elig">
      <input id={id} type="checkbox" onChange={(event) => event.target.checked && confirmEligibility()} />
      <label htmlFor={id}>I am not a US person or resident of a restricted country</label>
    </div>
  );
}
