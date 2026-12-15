import { describe, expect, it } from "vitest";
import { STALE_AFTER_MS, staleLabel } from "./stale-notice";

const now = Date.parse("2026-12-15T18:30:00Z");

describe("staleLabel", () => {
  it("says nothing while data is fresh or missing", () => {
    expect(staleLabel(now - 60_000, now)).toBeNull();
    expect(staleLabel(now - STALE_AFTER_MS, now)).toBeNull();
    expect(staleLabel(null, now)).toBeNull();
  });

  it("names the time in New York once data is older than the limit", () => {
    expect(staleLabel(now - STALE_AFTER_MS - 1, now)).toBe("Live prices paused · showing prices from 1:19 PM ET");
  });

  it("adds the date when the data is from an earlier day", () => {
    expect(staleLabel(Date.parse("2026-12-14T20:00:00Z"), now)).toBe("Live prices paused · showing prices from Dec 14, 3:00 PM ET");
  });
});

describe("staleLabel off-hours", () => {
  const saturday = Date.parse("2026-12-19T15:00:00Z");

  it("allows one missed off-hours slot before warning", () => {
    expect(staleLabel(saturday - 20 * 60_000, saturday)).toBeNull();
    expect(staleLabel(saturday - 26 * 60_000, saturday)).toBe("Live prices paused · showing prices from 9:34 AM ET");
  });
});
