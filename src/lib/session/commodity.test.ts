import { describe, expect, it } from "vitest";
import { commoditySession } from "./commodity";

const t = (iso: string) => Date.parse(iso);

describe("commoditySession", () => {
  it("is weekend on Sunday before 18:00 NY", () => {
    const now = t("2026-12-06T22:59:59Z");
    expect(commoditySession(now)).toEqual({
      session: "closed",
      closedReason: "weekend",
      isHalfDay: false,
      nextOpenAt: t("2026-12-06T23:00:00Z"),
      nextCloseAt: null,
      asOf: now,
    });
  });

  it("opens Sunday at 18:00 NY", () => {
    const now = t("2026-12-06T23:00:00Z");
    expect(commoditySession(now)).toEqual({
      session: "open",
      closedReason: null,
      isHalfDay: false,
      nextOpenAt: t("2026-12-07T23:00:00Z"),
      nextCloseAt: t("2026-12-07T22:00:00Z"),
      asOf: now,
    });
  });

  it("is open during the day Monday to Friday", () => {
    for (const iso of ["2026-12-07T15:00:00Z", "2026-12-09T05:00:00Z", "2026-12-11T15:00:00Z"]) {
      expect(commoditySession(t(iso)).session).toBe("open");
    }
  });

  it("takes the 17:00 to 18:00 daily break Monday to Thursday", () => {
    const tuesday = commoditySession(t("2026-12-08T22:30:00Z"));
    expect(tuesday.session).toBe("closed");
    expect(tuesday.closedReason).toBe("daily_break");
    expect(tuesday.nextOpenAt).toBe(t("2026-12-08T23:00:00Z"));
    expect(tuesday.nextCloseAt).toBeNull();
    expect(commoditySession(t("2026-12-07T22:00:00Z")).closedReason).toBe("daily_break");
    expect(commoditySession(t("2026-12-10T22:30:00Z")).closedReason).toBe("daily_break");
    expect(commoditySession(t("2026-12-08T21:59:59Z")).session).toBe("open");
    expect(commoditySession(t("2026-12-08T23:00:00Z")).session).toBe("open");
  });

  it("closes for the weekend at Friday 17:00 NY", () => {
    const before = commoditySession(t("2026-12-11T21:59:59Z"));
    expect(before.session).toBe("open");
    expect(before.nextCloseAt).toBe(t("2026-12-11T22:00:00Z"));
    expect(before.nextOpenAt).toBe(t("2026-12-13T23:00:00Z"));

    const friday = commoditySession(t("2026-12-11T22:00:00Z"));
    expect(friday.session).toBe("closed");
    expect(friday.closedReason).toBe("weekend");
    expect(friday.nextOpenAt).toBe(t("2026-12-13T23:00:00Z"));
    expect(commoditySession(t("2026-12-12T23:30:00Z")).closedReason).toBe("weekend");
  });

  it("follows EDT in summer", () => {
    expect(commoditySession(t("2026-07-07T21:30:00Z")).closedReason).toBe("daily_break");
    expect(commoditySession(t("2026-07-07T22:00:00Z")).session).toBe("open");
    expect(commoditySession(t("2026-07-07T20:59:59Z")).nextCloseAt).toBe(t("2026-07-07T21:00:00Z"));
  });

  it("reopens at the DST-shifted time on the spring-forward Sunday", () => {
    const friday = commoditySession(t("2026-03-06T22:00:00Z"));
    expect(friday.closedReason).toBe("weekend");
    expect(friday.nextOpenAt).toBe(t("2026-03-08T22:00:00Z"));
    expect(commoditySession(t("2026-03-08T21:59:59Z")).closedReason).toBe("weekend");
    expect(commoditySession(t("2026-03-08T22:00:00Z")).session).toBe("open");
  });

  it("reopens at the DST-shifted time on the fall-back Sunday", () => {
    expect(commoditySession(t("2026-11-01T22:59:59Z")).closedReason).toBe("weekend");
    const open = commoditySession(t("2026-11-01T23:00:00Z"));
    expect(open.session).toBe("open");
    expect(open.nextCloseAt).toBe(t("2026-11-02T22:00:00Z"));
  });

  it("rejects a non-finite timestamp", () => {
    expect(() => commoditySession(Number.POSITIVE_INFINITY)).toThrow(RangeError);
  });
});
