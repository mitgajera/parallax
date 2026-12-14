import { describe, expect, it } from "vitest";
import type { ReferenceQuote, SessionState } from "@/lib/domain/types";
import { classifyForeignGap, classifyGap, DEFAULT_MAX_REFERENCE_AGE_MS, DEFAULT_MAX_TOKEN_AGE_MS, isForeignListing } from "./gap";

const NOW = Date.parse("2026-12-02T15:00:00Z");
const MIN = 60_000;

const reference: ReferenceQuote = {
  symbol: "NVDA",
  price: 156.67,
  open: 155,
  previousClose: 154,
  observedAt: NOW - MIN,
  source: "finnhub",
};

function session(kind: SessionState["session"]): SessionState {
  return {
    session: kind,
    closedReason: kind === "closed" ? "overnight" : null,
    isHalfDay: false,
    nextOpenAt: NOW + 3_600_000,
    nextCloseAt: kind === "open" ? NOW + 3_600_000 : null,
    asOf: NOW,
  };
}

function input(overrides: Partial<Parameters<typeof classifyGap>[0]> = {}) {
  return {
    tokenPricePerShareUsd: 153.43,
    tokenObservedAt: NOW - MIN,
    reference,
    session: session("open"),
    now: NOW,
    ...overrides,
  };
}

describe("classifyGap", () => {
  it("exports a 3 minute reference limit and a 10 minute token limit", () => {
    expect(DEFAULT_MAX_REFERENCE_AGE_MS).toBe(180_000);
    expect(DEFAULT_MAX_TOKEN_AGE_MS).toBe(600_000);
  });

  it("is an actionable premium when open and both quotes are fresh", () => {
    const verdict = classifyGap(input());
    expect(verdict.kind).toBe("premium");
    expect(verdict.actionable).toBe(true);
    expect(verdict.gapPct).toBeCloseTo(-2.068041, 6);
    expect(verdict.tokenPricePerShareUsd).toBe(153.43);
    expect(verdict.reference).toBe(reference);
  });

  it("rejects a session state computed for a different time", () => {
    expect(() => classifyGap(input({ session: { ...session("open"), asOf: NOW - 5 * MIN } }))).toThrow(RangeError);
    expect(classifyGap(input({ session: { ...session("open"), asOf: NOW - 30_000 } })).kind).toBe("premium");
  });

  it("never treats a session as open at or after its close", () => {
    const pastClose = classifyGap(input({ session: { ...session("open"), nextCloseAt: NOW } }));
    expect(pastClose.kind).toBe("drift");
    if (pastClose.kind === "drift") expect(pastClose.reason).toBe("market_closed");
    const missingClose = classifyGap(input({ session: { ...session("open"), nextCloseAt: null } }));
    expect(missingClose.kind).toBe("drift");
  });

  it("treats timestamps more than a minute in the future as stale", () => {
    const futureRef = classifyGap(input({ reference: { ...reference, observedAt: NOW + 365 * 24 * 60 * MIN } }));
    expect(futureRef.kind).toBe("drift");
    if (futureRef.kind === "drift") expect(futureRef.reason).toBe("stale_reference");
    const futureToken = classifyGap(input({ tokenObservedAt: NOW + 2 * MIN }));
    if (futureToken.kind === "drift") expect(futureToken.reason).toBe("stale_token");
    expect(futureToken.kind).toBe("drift");
    expect(classifyGap(input({ tokenObservedAt: NOW + 30_000, reference: { ...reference, observedAt: NOW + 30_000 } })).kind).toBe("premium");
  });

  it("computes a positive gap for a token above the reference", () => {
    const verdict = classifyGap(input({ tokenPricePerShareUsd: 160, reference: { ...reference, price: 128 } }));
    expect(verdict.gapPct).toBeCloseTo(25, 12);
    expect(verdict.kind).toBe("premium");
  });

  it("never treats a gap beyond 25% as actionable, since it signals a unit or data mismatch", () => {
    const ewyx = classifyGap(input({ tokenPricePerShareUsd: 563.85, reference: { ...reference, price: 155.19 } }));
    expect(ewyx.kind).toBe("drift");
    if (ewyx.kind === "drift") expect(ewyx.reason).toBe("implausible_gap");
    expect(ewyx.gapPct).toBeCloseTo(263.33, 2);
    const deepDiscount = classifyGap(input({ tokenPricePerShareUsd: 70, reference: { ...reference, price: 100 } }));
    if (deepDiscount.kind === "drift") expect(deepDiscount.reason).toBe("implausible_gap");
    expect(deepDiscount.kind).toBe("drift");
  });

  it.each([
    ["pre", "pre_market"],
    ["post", "post_market"],
    ["closed", "market_closed"],
  ] as const)("is drift with fair value during %s", (kind, reason) => {
    const verdict = classifyGap(input({ session: session(kind) }));
    expect(verdict).toEqual({
      kind: "drift",
      actionable: false,
      gapPct: verdict.gapPct,
      tokenPricePerShareUsd: 153.43,
      fairValue: 156.67,
      reason,
      reference,
    });
    expect(verdict.gapPct).toBeCloseTo(-2.068041, 6);
  });

  it("is drift with stale_reference when open but the reference is stale", () => {
    const verdict = classifyGap(input({ reference: { ...reference, observedAt: NOW - 600_001 } }));
    expect(verdict.kind).toBe("drift");
    expect(verdict.actionable).toBe(false);
    if (verdict.kind === "drift") expect(verdict.reason).toBe("stale_reference");
  });

  it("is drift with stale_token when the token quote is stale", () => {
    const verdict = classifyGap(input({ tokenObservedAt: NOW - 600_001 }));
    if (verdict.kind !== "drift") throw new Error("expected drift");
    expect(verdict.reason).toBe("stale_token");
    expect(verdict.fairValue).toBe(156.67);
  });

  it("reports stale_token before any session reason", () => {
    for (const kind of ["pre", "post", "closed", "open"] as const) {
      const verdict = classifyGap(
        input({
          session: session(kind),
          tokenObservedAt: NOW - 2 * 600_000,
          reference: { ...reference, observedAt: NOW - 2 * 600_000 },
        }),
      );
      if (verdict.kind !== "drift") throw new Error("expected drift");
      expect(verdict.reason).toBe("stale_token");
    }
  });

  it("reports the session reason before stale_reference", () => {
    const stale = { ...reference, observedAt: NOW - 2 * 600_000 };
    const verdict = classifyGap(input({ session: session("closed"), reference: stale }));
    if (verdict.kind !== "drift") throw new Error("expected drift");
    expect(verdict.reason).toBe("market_closed");
  });

  it("treats a quote exactly at the max age as fresh and one millisecond older as stale", () => {
    const atLimit = classifyGap(
      input({ tokenObservedAt: NOW - 600_000, reference: { ...reference, observedAt: NOW - 180_000 } }),
    );
    expect(atLimit.kind).toBe("premium");
    const tokenOver = classifyGap(input({ tokenObservedAt: NOW - 600_001 }));
    expect(tokenOver.kind).toBe("drift");
    const refOver = classifyGap(input({ reference: { ...reference, observedAt: NOW - 180_001 } }));
    expect(refOver.kind).toBe("drift");
  });

  it("honours custom max ages", () => {
    const tight = classifyGap(input({ maxTokenAgeMs: 30_000 }));
    if (tight.kind !== "drift") throw new Error("expected drift");
    expect(tight.reason).toBe("stale_token");
    const tightRef = classifyGap(input({ maxReferenceAgeMs: 59_999 }));
    if (tightRef.kind !== "drift") throw new Error("expected drift");
    expect(tightRef.reason).toBe("stale_reference");
    expect(classifyGap(input({ maxReferenceAgeMs: 60_000, maxTokenAgeMs: 60_000 })).kind).toBe("premium");
  });

  it("rejects non-positive or non-finite prices and invalid times", () => {
    for (const bad of [0, -1, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(() => classifyGap(input({ tokenPricePerShareUsd: bad }))).toThrow(RangeError);
      expect(() => classifyGap(input({ reference: { ...reference, price: bad } }))).toThrow(RangeError);
    }
    expect(() => classifyGap(input({ now: Number.NaN }))).toThrow(RangeError);
    expect(() => classifyGap(input({ tokenObservedAt: Number.NaN }))).toThrow(RangeError);
    expect(() => classifyGap(input({ maxTokenAgeMs: -1 }))).toThrow(RangeError);
  });
});

describe("foreign listings", () => {
  const hk: ReferenceQuote = { symbol: "700.HK", price: 44.32, open: null, previousClose: null, observedAt: NOW - 30 * MIN, source: "jupiter" };

  it("recognises non-US symbols but not US share classes", () => {
    expect(isForeignListing("700.HK")).toBe(true);
    expect(isForeignListing("1810.HK")).toBe(true);
    expect(isForeignListing("BRK.B")).toBe(false);
    expect(isForeignListing("NVDA")).toBe(false);
    expect(isForeignListing(null)).toBe(false);
  });

  it("always returns drift, never an actionable premium", () => {
    const verdict = classifyForeignGap({ tokenPricePerShareUsd: 44.29, tokenObservedAt: NOW - MIN, reference: hk, now: NOW });
    expect(verdict).toMatchObject({ kind: "drift", actionable: false, reason: "foreign_session", fairValue: 44.32 });
    expect(verdict.gapPct).toBeCloseTo((44.29 / 44.32 - 1) * 100, 10);
  });

  it("flags implausible gaps before anything else, then stale tokens", () => {
    expect(classifyForeignGap({ tokenPricePerShareUsd: 80, tokenObservedAt: NOW - MIN, reference: hk, now: NOW })).toMatchObject({ reason: "implausible_gap" });
    expect(
      classifyForeignGap({ tokenPricePerShareUsd: 44, tokenObservedAt: NOW - DEFAULT_MAX_TOKEN_AGE_MS - MIN, reference: hk, now: NOW }),
    ).toMatchObject({ reason: "stale_token" });
  });

  it("reports a stale foreign reference instead of a gap label", () => {
    const old = { ...hk, observedAt: NOW - 5 * 24 * 60 * MIN };
    expect(classifyForeignGap({ tokenPricePerShareUsd: 44, tokenObservedAt: NOW - MIN, reference: old, now: NOW })).toMatchObject({
      kind: "drift",
      actionable: false,
      reason: "stale_reference",
    });
  });

  it("treats unknown share-class suffixes as foreign", () => {
    expect(isForeignListing("VOD.L")).toBe(true);
    expect(isForeignListing("HEI.A")).toBe(false);
  });

  it("rejects non-positive prices", () => {
    expect(() => classifyForeignGap({ tokenPricePerShareUsd: 0, tokenObservedAt: NOW, reference: hk, now: NOW })).toThrow(RangeError);
    expect(() => classifyForeignGap({ tokenPricePerShareUsd: 1, tokenObservedAt: NOW, reference: { ...hk, price: -1 }, now: NOW })).toThrow(RangeError);
  });
});
