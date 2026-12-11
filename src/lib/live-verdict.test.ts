import { describe, expect, it } from "vitest";
import type { MarketSession } from "@/lib/domain/types";
import { LIVE_MAX_AGE_MS, liveVerdict } from "./live-verdict";

const NOW = Date.UTC(2026, 11, 10, 16, 0);
const sessions = (equities: MarketSession, commodities: MarketSession = "open") => ({ equities: { session: equities }, commodities: { session: commodities } });
const open = sessions("open");
const row = (over: Partial<Parameters<typeof liveVerdict>[0]> = {}) => ({
  observedAt: NOW - 60_000,
  referenceObservedAt: NOW - 60_000,
  verdict: "premium" as "premium" | "drift" | null,
  driftReason: null as Parameters<typeof liveVerdict>[0]["driftReason"],
  ...over,
});

describe("liveVerdict", () => {
  it("keeps a fresh premium while the session is open", () => {
    expect(liveVerdict(row(), "stock", open, NOW).verdict).toBe("premium");
  });

  it("downgrades a premium recorded before the close once the market is closed", () => {
    expect(liveVerdict(row(), "stock", sessions("closed"), NOW)).toMatchObject({ verdict: "drift", driftReason: "market_closed" });
  });

  it("maps pre and post market to their drift reasons", () => {
    expect(liveVerdict(row(), "stock", sessions("pre"), NOW).driftReason).toBe("pre_market");
    expect(liveVerdict(row(), "stock", sessions("post"), NOW).driftReason).toBe("post_market");
  });

  it("uses the equity session for ETFs and the commodity session for commodities", () => {
    expect(liveVerdict(row(), "etf", sessions("closed"), NOW).verdict).toBe("drift");
    expect(liveVerdict(row(), "commodity", sessions("closed", "open"), NOW).verdict).toBe("premium");
    expect(liveVerdict(row(), "commodity", sessions("open", "closed"), NOW).verdict).toBe("drift");
  });

  it("marks a premium as stale once the token or reference evidence is too old", () => {
    expect(liveVerdict(row({ observedAt: NOW - LIVE_MAX_AGE_MS - 1 }), "stock", open, NOW)).toMatchObject({ verdict: "drift", driftReason: "stale_reference" });
    expect(liveVerdict(row({ referenceObservedAt: NOW - LIVE_MAX_AGE_MS - 1 }), "stock", open, NOW).verdict).toBe("drift");
    expect(liveVerdict(row({ observedAt: NOW - LIVE_MAX_AGE_MS, referenceObservedAt: null }), "stock", open, NOW).verdict).toBe("premium");
  });

  it("treats unknown sessions as closed", () => {
    expect(liveVerdict(row(), "stock", null, NOW).verdict).toBe("drift");
    expect(liveVerdict(row(), "commodity", null, NOW).verdict).toBe("drift");
  });

  it("returns drift and missing verdicts unchanged and never mutates the input", () => {
    const drift = row({ verdict: "drift", driftReason: "implausible_gap" });
    const none = row({ verdict: null });
    expect(liveVerdict(drift, "stock", open, NOW)).toBe(drift);
    expect(liveVerdict(none, "stock", open, NOW)).toBe(none);
    const premium = row();
    liveVerdict(premium, "stock", sessions("closed"), NOW);
    expect(premium.verdict).toBe("premium");
  });
});
