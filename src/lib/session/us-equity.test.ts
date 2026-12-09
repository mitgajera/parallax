import { describe, expect, it } from "vitest";
import type { MarketHoliday } from "@/lib/domain/types";
import { usEquitySession, weekendClosures } from "./us-equity";

const t = (iso: string) => Date.parse(iso);

const holidays: MarketHoliday[] = [
  { date: "2026-11-26", tradingHours: null },
  { date: "2026-11-27", tradingHours: { open: "09:30", close: "13:00" } },
  { date: "2026-12-24", tradingHours: { open: "09:30", close: "13:00" } },
  { date: "2026-12-25", tradingHours: null },
];

describe("usEquitySession in winter (EST)", () => {
  it("is overnight just before pre-market starts at 04:00", () => {
    const s = usEquitySession(t("2026-12-02T08:59:59Z"), holidays);
    expect(s.session).toBe("closed");
    expect(s.closedReason).toBe("overnight");
    expect(s.nextOpenAt).toBe(t("2026-12-02T14:30:00Z"));
    expect(s.nextCloseAt).toBeNull();
  });

  it("is pre-market from 04:00", () => {
    const s = usEquitySession(t("2026-12-02T09:00:00Z"), holidays);
    expect(s.session).toBe("pre");
    expect(s.closedReason).toBeNull();
  });

  it("is pre-market one minute before the open", () => {
    const now = t("2026-12-02T14:29:00Z");
    const s = usEquitySession(now, holidays);
    expect(s).toEqual({
      session: "pre",
      closedReason: null,
      isHalfDay: false,
      nextOpenAt: t("2026-12-02T14:30:00Z"),
      nextCloseAt: null,
      asOf: now,
    });
  });

  it("is open exactly at 09:30 with the next open on the following day", () => {
    const now = t("2026-12-02T14:30:00Z");
    const s = usEquitySession(now, holidays);
    expect(s).toEqual({
      session: "open",
      closedReason: null,
      isHalfDay: false,
      nextOpenAt: t("2026-12-03T14:30:00Z"),
      nextCloseAt: t("2026-12-02T21:00:00Z"),
      asOf: now,
    });
  });

  it("is still open one second before the 16:00 close", () => {
    const s = usEquitySession(t("2026-12-02T20:59:59Z"), holidays);
    expect(s.session).toBe("open");
    expect(s.nextCloseAt).toBe(t("2026-12-02T21:00:00Z"));
  });

  it("is post-market from 16:00", () => {
    const s = usEquitySession(t("2026-12-02T21:00:00Z"), holidays);
    expect(s.session).toBe("post");
    expect(s.closedReason).toBeNull();
    expect(s.nextCloseAt).toBeNull();
    expect(s.nextOpenAt).toBe(t("2026-12-03T14:30:00Z"));
  });

  it("is post-market until the last second before 20:00 NY, which is the next UTC day", () => {
    const s = usEquitySession(t("2026-12-03T00:59:59Z"), holidays);
    expect(s.session).toBe("post");
    expect(s.nextOpenAt).toBe(t("2026-12-03T14:30:00Z"));
  });

  it("treats 20:00 NY as the exclusive end of post-market", () => {
    expect(usEquitySession(t("2026-12-03T01:00:00Z"), holidays).closedReason).toBe("overnight");
    const s = usEquitySession(t("2026-12-03T01:00:01Z"), holidays);
    expect(s.session).toBe("closed");
    expect(s.closedReason).toBe("overnight");
    expect(s.nextOpenAt).toBe(t("2026-12-03T14:30:00Z"));
  });

  it("uses the NY date, not the UTC date, overnight", () => {
    const s = usEquitySession(t("2026-12-03T04:59:59Z"), holidays);
    expect(s.closedReason).toBe("overnight");
    expect(s.nextOpenAt).toBe(t("2026-12-03T14:30:00Z"));
  });
});

describe("usEquitySession in summer (EDT)", () => {
  it("opens at 13:30Z", () => {
    expect(usEquitySession(t("2026-07-01T13:29:59Z"), []).session).toBe("pre");
    const s = usEquitySession(t("2026-07-01T13:30:00Z"), []);
    expect(s.session).toBe("open");
    expect(s.nextCloseAt).toBe(t("2026-07-01T20:00:00Z"));
    expect(s.nextOpenAt).toBe(t("2026-07-02T13:30:00Z"));
  });

  it("starts pre-market at 08:00Z and post-market at 20:00Z", () => {
    expect(usEquitySession(t("2026-07-01T07:59:59Z"), []).closedReason).toBe("overnight");
    expect(usEquitySession(t("2026-07-01T08:00:00Z"), []).session).toBe("pre");
    expect(usEquitySession(t("2026-07-01T20:00:00Z"), []).session).toBe("post");
    expect(usEquitySession(t("2026-07-01T23:59:59Z"), []).session).toBe("post");
    expect(usEquitySession(t("2026-07-02T00:00:00Z"), []).closedReason).toBe("overnight");
  });
});

describe("usEquitySession around DST changes", () => {
  it("is weekend on the spring-forward Sunday", () => {
    const s = usEquitySession(t("2026-03-08T12:00:00Z"), []);
    expect(s.closedReason).toBe("weekend");
    expect(s.nextOpenAt).toBe(t("2026-03-09T13:30:00Z"));
  });

  it("opens at 13:30Z on the Monday after spring forward, after a 14:30Z open the Friday before", () => {
    expect(usEquitySession(t("2026-03-06T14:30:00Z"), []).session).toBe("open");
    expect(usEquitySession(t("2026-03-06T14:29:59Z"), []).session).toBe("pre");
    const friday = usEquitySession(t("2026-03-06T21:00:00Z"), []);
    expect(friday.session).toBe("post");
    expect(friday.nextOpenAt).toBe(t("2026-03-09T13:30:00Z"));
    expect(usEquitySession(t("2026-03-09T13:29:59Z"), []).session).toBe("pre");
    expect(usEquitySession(t("2026-03-09T13:30:00Z"), []).session).toBe("open");
    expect(usEquitySession(t("2026-03-09T07:59:59Z"), []).closedReason).toBe("overnight");
    expect(usEquitySession(t("2026-03-09T08:00:00Z"), []).session).toBe("pre");
  });

  it("opens at 14:30Z on the Monday after fall back, after a 13:30Z open the Friday before", () => {
    expect(usEquitySession(t("2026-10-30T13:30:00Z"), []).session).toBe("open");
    expect(usEquitySession(t("2026-10-30T20:00:00Z"), []).session).toBe("post");
    const sunday = usEquitySession(t("2026-11-01T12:00:00Z"), []);
    expect(sunday.closedReason).toBe("weekend");
    expect(sunday.nextOpenAt).toBe(t("2026-11-02T14:30:00Z"));
    expect(usEquitySession(t("2026-10-31T15:00:00Z"), []).nextOpenAt).toBe(t("2026-11-02T14:30:00Z"));
    expect(usEquitySession(t("2026-11-02T14:29:59Z"), []).session).toBe("pre");
    const monday = usEquitySession(t("2026-11-02T14:30:00Z"), []);
    expect(monday.session).toBe("open");
    expect(monday.nextCloseAt).toBe(t("2026-11-02T21:00:00Z"));
  });

  it("treats Friday evening NY as Friday even though UTC is already Saturday", () => {
    const s = usEquitySession(t("2026-12-05T00:30:00Z"), []);
    expect(s.session).toBe("post");
    expect(s.nextOpenAt).toBe(t("2026-12-07T14:30:00Z"));
  });
});

describe("usEquitySession on weekends and holidays", () => {
  it("is closed for the weekend on Saturday and Sunday", () => {
    for (const iso of ["2026-12-05T15:00:00Z", "2026-12-06T15:00:00Z", "2026-12-06T09:30:00Z"]) {
      const s = usEquitySession(t(iso), holidays);
      expect(s.session).toBe("closed");
      expect(s.closedReason).toBe("weekend");
      expect(s.isHalfDay).toBe(false);
      expect(s.nextCloseAt).toBeNull();
      expect(s.nextOpenAt).toBe(t("2026-12-07T14:30:00Z"));
    }
  });

  it("moves nextOpenAt from Friday post-market to Monday", () => {
    const s = usEquitySession(t("2026-12-04T21:30:00Z"), holidays);
    expect(s.session).toBe("post");
    expect(s.nextOpenAt).toBe(t("2026-12-07T14:30:00Z"));
  });

  it("is closed all day on a full holiday", () => {
    for (const iso of ["2026-12-25T10:00:00Z", "2026-12-25T15:00:00Z", "2026-12-25T22:00:00Z"]) {
      const s = usEquitySession(t(iso), holidays);
      expect(s.session).toBe("closed");
      expect(s.closedReason).toBe("holiday");
      expect(s.isHalfDay).toBe(false);
      expect(s.nextCloseAt).toBeNull();
      expect(s.nextOpenAt).toBe(t("2026-12-28T14:30:00Z"));
    }
  });

  it("is open on a regular day when the holiday list is empty", () => {
    expect(usEquitySession(t("2026-12-25T15:00:00Z"), []).session).toBe("open");
  });

  it("runs a half day with an early close and post-market until 17:00", () => {
    expect(usEquitySession(t("2026-12-24T09:00:00Z"), holidays).session).toBe("pre");
    const open = usEquitySession(t("2026-12-24T17:59:59Z"), holidays);
    expect(open.session).toBe("open");
    expect(open.isHalfDay).toBe(true);
    expect(open.nextCloseAt).toBe(t("2026-12-24T18:00:00Z"));
    expect(open.nextOpenAt).toBe(t("2026-12-28T14:30:00Z"));

    const post = usEquitySession(t("2026-12-24T18:00:00Z"), holidays);
    expect(post.session).toBe("post");
    expect(post.isHalfDay).toBe(true);
    expect(post.nextCloseAt).toBeNull();
    expect(usEquitySession(t("2026-12-24T21:59:59Z"), holidays).session).toBe("post");

    const after = usEquitySession(t("2026-12-24T22:00:00Z"), holidays);
    expect(after.session).toBe("closed");
    expect(after.closedReason).toBe("overnight");
    expect(after.isHalfDay).toBe(true);
  });

  it("skips a Friday holiday plus the weekend for nextOpenAt", () => {
    const s = usEquitySession(t("2026-12-24T23:00:00Z"), holidays);
    expect(s.nextOpenAt).toBe(t("2026-12-28T14:30:00Z"));
  });

  it("points nextOpenAt at a half day open after a full holiday", () => {
    const s = usEquitySession(t("2026-11-25T22:00:00Z"), holidays);
    expect(s.session).toBe("post");
    expect(s.nextOpenAt).toBe(t("2026-11-27T14:30:00Z"));
    const thanksgiving = usEquitySession(t("2026-11-26T16:00:00Z"), holidays);
    expect(thanksgiving.closedReason).toBe("holiday");
    expect(thanksgiving.nextOpenAt).toBe(t("2026-11-27T14:30:00Z"));
  });

  it("uses a non-standard half day open time", () => {
    const late: MarketHoliday[] = [{ date: "2026-12-02", tradingHours: { open: "10:00", close: "13:00" } }];
    expect(usEquitySession(t("2026-12-02T14:45:00Z"), late).session).toBe("pre");
    expect(usEquitySession(t("2026-12-02T14:45:00Z"), late).nextOpenAt).toBe(t("2026-12-02T15:00:00Z"));
    expect(usEquitySession(t("2026-12-02T15:00:00Z"), late).session).toBe("open");
  });

  it("rejects invalid input", () => {
    expect(() => usEquitySession(Number.NaN, [])).toThrow(RangeError);
    expect(() =>
      usEquitySession(t("2026-12-02T15:00:00Z"), [{ date: "2026-12-02", tradingHours: { open: "13:00", close: "09:30" } }]),
    ).toThrow(RangeError);
    expect(() =>
      usEquitySession(t("2026-12-02T15:00:00Z"), [{ date: "2026-12-02", tradingHours: { open: "9:30", close: "13:00" } }]),
    ).toThrow(RangeError);
  });
});

describe("weekendClosures", () => {
  it("pairs each Friday close with the next Monday open", () => {
    expect(weekendClosures("2026-12-01", "2026-12-11", holidays)).toEqual([
      { closeAt: t("2026-12-04T21:00:00Z"), openAt: t("2026-12-07T14:30:00Z"), closeDate: "2026-12-04", openDate: "2026-12-07" },
      { closeAt: t("2026-12-11T21:00:00Z"), openAt: t("2026-12-14T14:30:00Z"), closeDate: "2026-12-11", openDate: "2026-12-14" },
    ]);
  });

  it("uses the half-day close and skips the Christmas holiday", () => {
    const closures = weekendClosures("2026-12-21", "2026-12-28", holidays);
    expect(closures).toEqual([
      { closeAt: t("2026-12-24T18:00:00Z"), openAt: t("2026-12-28T14:30:00Z"), closeDate: "2026-12-24", openDate: "2026-12-28" },
    ]);
  });

  it("extends across a Monday holiday", () => {
    const mlk: MarketHoliday[] = [{ date: "2027-01-18", tradingHours: null }];
    expect(weekendClosures("2027-01-15", "2027-01-15", mlk)).toEqual([
      { closeAt: t("2027-01-15T21:00:00Z"), openAt: t("2027-01-19T14:30:00Z"), closeDate: "2027-01-15", openDate: "2027-01-19" },
    ]);
  });

  it("ignores a midweek holiday and closures that start before the range", () => {
    const july: MarketHoliday[] = [{ date: "2027-07-05", tradingHours: null }];
    expect(weekendClosures("2027-06-30", "2027-07-01", july)).toEqual([]);
    expect(weekendClosures("2026-12-05", "2026-12-06", holidays)).toEqual([]);
  });
});
