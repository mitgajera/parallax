import { describe, expect, it } from "vitest";
import { isBusyWindow, OFF_HOURS_EVERY_MINUTES, shouldRunNow } from "./cadence";

const at = (iso: string) => Date.parse(iso);

describe("isBusyWindow", () => {
  it("covers 9:00 to 16:15 ET on weekdays in winter (EST, UTC-5)", () => {
    expect(isBusyWindow(at("2026-12-15T13:59:00Z"))).toBe(false);
    expect(isBusyWindow(at("2026-12-15T14:00:00Z"))).toBe(true);
    expect(isBusyWindow(at("2026-12-15T14:30:00Z"))).toBe(true);
    expect(isBusyWindow(at("2026-12-15T21:14:00Z"))).toBe(true);
    expect(isBusyWindow(at("2026-12-15T21:15:00Z"))).toBe(false);
  });

  it("follows daylight saving time in summer (EDT, UTC-4)", () => {
    expect(isBusyWindow(at("2026-07-14T12:59:00Z"))).toBe(false);
    expect(isBusyWindow(at("2026-07-14T13:00:00Z"))).toBe(true);
    expect(isBusyWindow(at("2026-07-14T20:14:00Z"))).toBe(true);
    expect(isBusyWindow(at("2026-07-14T20:15:00Z"))).toBe(false);
  });

  it("handles the days the clocks change", () => {
    expect(isBusyWindow(at("2026-03-09T13:30:00Z"))).toBe(true);
    expect(isBusyWindow(at("2026-11-02T14:30:00Z"))).toBe(true);
    expect(isBusyWindow(at("2026-11-02T13:30:00Z"))).toBe(false);
  });

  it("is never busy on weekends, including Saturday midday and Sunday evening", () => {
    expect(isBusyWindow(at("2026-12-12T15:00:00Z"))).toBe(false);
    expect(isBusyWindow(at("2026-12-13T23:00:00Z"))).toBe(false);
  });

  it("uses the New York date, not the UTC date, near midnight", () => {
    expect(isBusyWindow(at("2026-12-12T02:00:00Z"))).toBe(false);
    expect(isBusyWindow(at("2026-12-15T04:30:00Z"))).toBe(false);
  });
});

describe("shouldRunNow", () => {
  it("runs every minute inside the busy window", () => {
    for (let minute = 0; minute < 30; minute++) {
      expect(shouldRunNow(at("2026-12-15T15:00:00Z") + minute * 60_000)).toBe(true);
    }
  });

  it("runs once every interval outside the busy window", () => {
    const start = at("2026-12-13T12:00:00Z");
    const runs = Array.from({ length: 60 }, (_, minute) => shouldRunNow(start + minute * 60_000)).filter(Boolean).length;
    expect(runs).toBe(60 / OFF_HOURS_EVERY_MINUTES);
  });

  it("treats a call a few seconds into the slot minute as that slot", () => {
    expect(shouldRunNow(at("2026-12-13T12:15:04Z"))).toBe(true);
    expect(shouldRunNow(at("2026-12-13T12:16:04Z"))).toBe(false);
  });
});

describe("shouldRunNow offset", () => {
  it("runs the edges slot one minute after the snapshot slot off-hours", () => {
    const slot = Date.parse("2026-12-19T15:00:00Z");
    expect(shouldRunNow(slot)).toBe(true);
    expect(shouldRunNow(slot, 1)).toBe(false);
    expect(shouldRunNow(slot + 60_000, 1)).toBe(true);
  });
});

describe("shouldRunNow jitter", () => {
  it("counts a call a second early as the slot", () => {
    const slot = Date.parse("2026-12-19T15:00:00Z");
    expect(shouldRunNow(slot - 1_000)).toBe(true);
    expect(shouldRunNow(slot + 29_000)).toBe(true);
    expect(shouldRunNow(slot + 31_000)).toBe(false);
  });
});
