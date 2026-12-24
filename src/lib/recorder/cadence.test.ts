import { describe, expect, it } from "vitest";
import { EXTENDED_HOURS_EVERY_MINUTES, isBusyWindow, LATE_CALL_MINUTES, lateRunDue, OFF_HOURS_EVERY_MINUTES, sampleEveryMinutes, shouldRunNow, slotDecision } from "./cadence";

const at = (iso: string) => Date.parse(iso);

describe("isBusyWindow", () => {
  it("covers 4:00 to 20:15 ET on weekdays in winter (EST, UTC-5)", () => {
    expect(isBusyWindow(at("2026-12-15T08:59:00Z"))).toBe(false);
    expect(isBusyWindow(at("2026-12-15T09:00:00Z"))).toBe(true);
    expect(isBusyWindow(at("2026-12-15T14:30:00Z"))).toBe(true);
    expect(isBusyWindow(at("2026-12-16T01:14:00Z"))).toBe(true);
    expect(isBusyWindow(at("2026-12-16T01:15:00Z"))).toBe(false);
  });

  it("follows daylight saving time in summer (EDT, UTC-4)", () => {
    expect(isBusyWindow(at("2026-07-14T07:59:00Z"))).toBe(false);
    expect(isBusyWindow(at("2026-07-14T08:00:00Z"))).toBe(true);
    expect(isBusyWindow(at("2026-07-15T00:14:00Z"))).toBe(true);
    expect(isBusyWindow(at("2026-07-15T00:15:00Z"))).toBe(false);
  });

  it("handles the days the clocks change", () => {
    expect(isBusyWindow(at("2026-03-09T13:30:00Z"))).toBe(true);
    expect(isBusyWindow(at("2026-11-02T14:30:00Z"))).toBe(true);
    expect(isBusyWindow(at("2026-11-02T08:30:00Z"))).toBe(false);
    expect(isBusyWindow(at("2026-11-02T09:30:00Z"))).toBe(true);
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
  it("counts a call from a few seconds early to late in the slot minute", () => {
    const slot = Date.parse("2026-12-19T15:00:00Z");
    expect(shouldRunNow(slot - 1_000)).toBe(true);
    expect(shouldRunNow(slot + 29_000)).toBe(true);
    expect(shouldRunNow(slot + 31_000)).toBe(true);
    expect(shouldRunNow(slot + 54_000)).toBe(true);
    expect(shouldRunNow(slot + 56_000)).toBe(false);
    expect(shouldRunNow(slot - 6_000)).toBe(false);
  });
});

describe("sampleEveryMinutes", () => {
  it("records every minute in the regular session and every few minutes before and after it (EST)", () => {
    expect(sampleEveryMinutes(at("2026-12-15T09:00:00Z"))).toBe(EXTENDED_HOURS_EVERY_MINUTES);
    expect(sampleEveryMinutes(at("2026-12-15T14:29:00Z"))).toBe(EXTENDED_HOURS_EVERY_MINUTES);
    expect(sampleEveryMinutes(at("2026-12-15T14:30:00Z"))).toBe(1);
    expect(sampleEveryMinutes(at("2026-12-15T20:59:00Z"))).toBe(1);
    expect(sampleEveryMinutes(at("2026-12-15T21:00:00Z"))).toBe(EXTENDED_HOURS_EVERY_MINUTES);
    expect(sampleEveryMinutes(at("2026-12-16T01:14:00Z"))).toBe(EXTENDED_HOURS_EVERY_MINUTES);
    expect(sampleEveryMinutes(at("2026-12-16T01:15:00Z"))).toBe(OFF_HOURS_EVERY_MINUTES);
  });

  it("follows daylight saving time for the regular session (EDT)", () => {
    expect(sampleEveryMinutes(at("2026-07-14T13:29:00Z"))).toBe(EXTENDED_HOURS_EVERY_MINUTES);
    expect(sampleEveryMinutes(at("2026-07-14T13:30:00Z"))).toBe(1);
    expect(sampleEveryMinutes(at("2026-07-14T20:00:00Z"))).toBe(EXTENDED_HOURS_EVERY_MINUTES);
  });

  it("uses the off-hours interval on weekends", () => {
    expect(sampleEveryMinutes(at("2026-12-12T15:00:00Z"))).toBe(OFF_HOURS_EVERY_MINUTES);
  });
});

describe("shouldRunNow in extended hours", () => {
  it("runs once every extended interval, and the edges slot one minute after", () => {
    const start = at("2026-12-15T10:00:00Z");
    const runs = Array.from({ length: 60 }, (_, minute) => shouldRunNow(start + minute * 60_000));
    expect(runs.filter(Boolean).length).toBe(60 / EXTENDED_HOURS_EVERY_MINUTES);
    expect(shouldRunNow(start)).toBe(true);
    expect(shouldRunNow(start, 1)).toBe(false);
    expect(shouldRunNow(start + 60_000, 1)).toBe(true);
  });
});

describe("slotDecision late catch-up", () => {
  const top = Date.parse("2026-12-24T08:00:00Z");

  it("runs on the slot minute and offers a late run for the next LATE_CALL_MINUTES only", () => {
    expect(slotDecision(top)).toEqual({ kind: "run" });
    expect(slotDecision(top + 60_400)).toEqual({ kind: "late", slotStart: top });
    expect(slotDecision(top + 69_000)).toEqual({ kind: "late", slotStart: top });
    expect(slotDecision(top + LATE_CALL_MINUTES * 60_000 + 30_000)).toEqual({ kind: "late", slotStart: top });
    expect(slotDecision(top + (LATE_CALL_MINUTES + 1) * 60_000)).toEqual({ kind: "skip" });
  });

  it("applies the edges offset to late calls", () => {
    expect(slotDecision(top + 60_000, 1)).toEqual({ kind: "run" });
    expect(slotDecision(top + 2 * 60_000, 1)).toEqual({ kind: "late", slotStart: top + 60_000 });
    expect(slotDecision(top, 1)).toEqual({ kind: "skip" });
  });

  it("offers late runs in extended hours on the five-minute slots", () => {
    const preMarket = Date.parse("2026-12-24T09:00:00Z");
    expect(slotDecision(preMarket + 61_000)).toEqual({ kind: "late", slotStart: preMarket });
    expect(slotDecision(preMarket + 3 * 60_000)).toEqual({ kind: "skip" });
  });

  it("never offers a late run during the regular session, which runs every minute", () => {
    expect(slotDecision(Date.parse("2026-12-24T15:01:30Z"))).toEqual({ kind: "run" });
  });

  it("runs late only when no run started in that slot", () => {
    expect(lateRunDue(top, null)).toBe(true);
    expect(lateRunDue(top, top - 15 * 60_000)).toBe(true);
    expect(lateRunDue(top, top - 4_000)).toBe(false);
    expect(lateRunDue(top, top + 61_000)).toBe(false);
  });
});
