import { describe, expect, it } from "vitest";
import { commoditySession, sessionFor, usEquitySession } from "./index";

const holidays = [{ date: "2026-12-25", tradingHours: null }];
const t = (iso: string) => Date.parse(iso);

describe("sessionFor", () => {
  it("uses US equity rules for stocks and ETFs", () => {
    const now = t("2026-12-25T15:00:00Z");
    expect(sessionFor("stock", now, holidays)).toEqual(usEquitySession(now, holidays));
    expect(sessionFor("etf", now, holidays).closedReason).toBe("holiday");
  });

  it("uses commodity rules for commodities and ignores holidays", () => {
    const now = t("2026-12-25T15:00:00Z");
    expect(sessionFor("commodity", now, holidays)).toEqual(commoditySession(now));
    expect(sessionFor("commodity", now, holidays).session).toBe("open");
  });
});
