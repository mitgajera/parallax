import { describe, expect, it } from "vitest";
import { addDays, nyWallTime, nyWallToEpoch, parseHhMm, weekdayOf } from "./ny-time";

describe("ny-time", () => {
  it("converts NY wall time to epoch across DST", () => {
    expect(nyWallToEpoch("2026-03-06", 9 * 60 + 30)).toBe(Date.parse("2026-03-06T14:30:00Z"));
    expect(nyWallToEpoch("2026-03-09", 9 * 60 + 30)).toBe(Date.parse("2026-03-09T13:30:00Z"));
    expect(nyWallToEpoch("2026-03-08", 4 * 60)).toBe(Date.parse("2026-03-08T08:00:00Z"));
    expect(nyWallToEpoch("2026-11-01", 4 * 60)).toBe(Date.parse("2026-11-01T09:00:00Z"));
    expect(nyWallToEpoch("2026-11-01", 18 * 60)).toBe(Date.parse("2026-11-01T23:00:00Z"));
  });

  it("reads NY wall time from epoch", () => {
    expect(nyWallTime(Date.parse("2026-12-03T00:59:59.999Z"))).toEqual({
      date: "2026-12-02",
      weekday: 3,
      minuteOfDay: 19 * 60 + 59,
    });
    expect(nyWallTime(Date.parse("2026-07-01T04:00:00Z"))).toEqual({ date: "2026-07-01", weekday: 3, minuteOfDay: 0 });
  });

  it("does date arithmetic across months and years", () => {
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
    expect(addDays("2026-02-28", 1)).toBe("2026-03-01");
    expect(weekdayOf("2026-12-05")).toBe(6);
  });

  it("parses HH:MM strictly", () => {
    expect(parseHhMm("13:00")).toBe(780);
    expect(() => parseHhMm("24:00")).toThrow(RangeError);
    expect(() => parseHhMm("1:00")).toThrow(RangeError);
    expect(() => addDays("2026-1-01", 1)).toThrow(RangeError);
  });
});
