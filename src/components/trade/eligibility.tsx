"use client";

import { useTermsAccepted, withTerms } from "@/components/app/terms-dialog";
import { Glyph } from "@/components/asset/glyphs";
import type { Eligibility } from "@/lib/geo";

export function useEligibilityConfirmed(): boolean {
  return useTermsAccepted();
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
  return (
    <div className="elig">
      <Glyph name="warn" />
      <span>
        Accept the terms once before trading live.{" "}
        <button type="button" className="elig-b" onClick={() => withTerms(() => {})}>
          Review terms
        </button>
      </span>
    </div>
  );
}
