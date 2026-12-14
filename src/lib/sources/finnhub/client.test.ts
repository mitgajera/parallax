import { describe, expect, it, vi } from "vitest";
import type { RateLimiter } from "@/lib/sources/rate-limit";
import { createFinnhubClient, toHolidays } from "./client";
import earnings from "./__fixtures__/earnings.json";
import marketHoliday from "./__fixtures__/market-holiday.json";
import marketStatus from "./__fixtures__/market-status.json";
import profileNvda from "./__fixtures__/profile-nvda.json";
import profileUnknown from "./__fixtures__/profile-unknown.json";
import quoteNvda from "./__fixtures__/quote-nvda.json";
import quoteUnknown from "./__fixtures__/quote-unknown.json";

const TEST_KEY = "test-finnhub-key";
const immediate: RateLimiter = { schedule: (task) => task() };

function clientReturning(body: unknown, status = 200) {
  const fetchImpl = vi.fn<typeof fetch>(async () =>
    new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } }),
  );
  const client = createFinnhubClient({ apiKey: TEST_KEY, fetchImpl, rateLimiter: immediate });
  return { client, fetchImpl };
}

describe("finnhub client", () => {
  it("sends the key only in the header", async () => {
    const { client, fetchImpl } = clientReturning(quoteNvda);
    await client.getQuote("NVDA");
    const [url, init] = fetchImpl.mock.calls[0];
    expect(String(url)).toBe("https://finnhub.io/api/v1/quote?symbol=NVDA");
    expect(String(url)).not.toContain(TEST_KEY);
    expect((init?.headers as Record<string, string>)["X-Finnhub-Token"]).toBe(TEST_KEY);
  });

  it("maps a quote to a reference quote with epoch ms", async () => {
    const { client } = clientReturning(quoteNvda);
    await expect(client.getQuote("NVDA")).resolves.toEqual({
      symbol: "NVDA",
      price: 156.67,
      open: 157.035,
      previousClose: 152.55,
      observedAt: 1796158800000,
      source: "finnhub",
    });
  });

  it("returns null for an unknown symbol", async () => {
    const { client } = clientReturning(quoteUnknown);
    await expect(client.getQuote("ZZZZQQ")).resolves.toBeNull();
  });

  it("returns null for a zero or negative price even with a timestamp", async () => {
    await expect(clientReturning({ ...quoteNvda, c: 0 }).client.getQuote("NVDA")).resolves.toBeNull();
    await expect(clientReturning({ ...quoteNvda, c: -1 }).client.getQuote("NVDA")).resolves.toBeNull();
    await expect(clientReturning({ ...quoteNvda, t: 0 }).client.getQuote("NVDA")).resolves.toBeNull();
  });

  it("rejects invalid symbols before calling the API", async () => {
    const { client, fetchImpl } = clientReturning(quoteNvda);
    await expect(client.getQuote("NVDA&x=1")).rejects.toThrow(RangeError);
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("makes one attempt per quote when retries are off, so every request can be counted", async () => {
    const fetchImpl = vi.fn<typeof fetch>(async () => new Response("busy", { status: 503 }));
    const client = createFinnhubClient({ apiKey: TEST_KEY, fetchImpl, rateLimiter: immediate, quoteRetries: 0 });
    await expect(client.getQuote("NVDA")).rejects.toThrow("503");
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it("rejects a malformed quote", async () => {
    const { client } = clientReturning({ c: "156.67", t: 1 });
    await expect(client.getQuote("NVDA")).rejects.toThrow(/Unexpected response shape/);
  });

  it("maps market status", async () => {
    const { client } = clientReturning(marketStatus);
    await expect(client.getMarketStatus()).resolves.toEqual({
      exchange: "US",
      isOpen: false,
      session: "pre-market",
      holiday: null,
      timezone: "America/New_York",
      observedAt: 1796202422000,
    });
  });

  it("parses holidays with half days, sorted ascending", async () => {
    const { client } = clientReturning(marketHoliday);
    const holidays = await client.getHolidays();
    const dates = holidays.map((h) => h.date);
    expect(dates).toEqual([...dates].sort());
    expect(holidays.find((h) => h.date === "2026-12-24")).toEqual({
      date: "2026-12-24",
      tradingHours: { open: "09:30", close: "13:00" },
    });
    expect(holidays.find((h) => h.date === "2026-12-25")).toEqual({ date: "2026-12-25", tradingHours: null });
    expect(holidays.find((h) => h.date === "2026-11-27")?.tradingHours).toEqual({ open: "09:30", close: "13:00" });
  });

  it("dedupes holidays by date, preferring a full closure", () => {
    const holidays = toHolidays([
      { eventName: "Christmas", atDate: "2026-12-25", tradingHour: "" },
      { eventName: "Christmas Eve", atDate: "2026-12-24", tradingHour: "09:30-13:00" },
      { eventName: "Christmas", atDate: "2026-12-25", tradingHour: "" },
      { eventName: "Odd", atDate: "2026-12-24", tradingHour: "" },
      { eventName: "Odd again", atDate: "2026-12-24", tradingHour: "09:30-13:00" },
    ]);
    expect(holidays).toEqual([
      { date: "2026-12-24", tradingHours: null },
      { date: "2026-12-25", tradingHours: null },
    ]);
  });

  it("drops half days with unusable hours instead of breaking the session engine", () => {
    const holidays = toHolidays([
      { eventName: "Too late", atDate: "2026-12-24", tradingHour: "09:30-18:00" },
      { eventName: "Backwards", atDate: "2026-11-27", tradingHour: "13:00-09:30" },
      { eventName: "Too early", atDate: "2026-07-02", tradingHour: "03:00-13:00" },
      { eventName: "Fine", atDate: "2026-07-03", tradingHour: "09:30-13:00" },
    ]);
    expect(holidays).toEqual([{ date: "2026-07-03", tradingHours: { open: "09:30", close: "13:00" } }]);
  });

  it("rejects a malformed trading hour", async () => {
    const { client } = clientReturning({
      data: [{ eventName: "X", atDate: "2026-12-24", tradingHour: "half day", postMarket: "" }],
      timezone: "America/New_York",
    });
    await expect(client.getHolidays()).rejects.toThrow(/Unexpected response shape/);
  });

  it("maps earnings timing", async () => {
    const { client, fetchImpl } = clientReturning({
      earningsCalendar: [
        ...earnings.earningsCalendar,
        { symbol: "MID", date: "2026-12-03", hour: "dmh" },
        { symbol: "ODD", date: "2026-12-03", hour: "weird" },
        { symbol: "NUL", date: "2026-12-03", hour: null },
      ],
    });
    const events = await client.getEarnings("2026-12-01", "2026-12-05");
    expect(String(fetchImpl.mock.calls[0][0])).toBe("https://finnhub.io/api/v1/calendar/earnings?from=2026-12-01&to=2026-12-05");
    expect(events.map((e) => e.timing)).toEqual(["bmo", "bmo", "amc", "amc", null, null, "dmh", null, null]);
    expect(events[0]).toEqual({ symbol: "JFIN", date: "2026-12-04", timing: "bmo" });
  });

  it("rejects bad earnings dates", async () => {
    const { client } = clientReturning(earnings);
    await expect(client.getEarnings("12/01/2026", "2026-12-05")).rejects.toThrow(RangeError);
  });

  it("maps a profile and returns null for an empty one", async () => {
    await expect(clientReturning(profileNvda).client.getProfile("NVDA")).resolves.toEqual({
      name: "NVIDIA Corporation",
      ticker: "NVDA",
      exchange: "NASDAQ NMS - GLOBAL MARKET",
      logo: "https://static2.finnhub.io/file/publicdatany/finnhubimage/stock_logo/942959144056.png",
    });
    await expect(clientReturning(profileUnknown).client.getProfile("ZZZZQQ")).resolves.toBeNull();
    await expect(clientReturning({ ...profileNvda, logo: "http://example.com/x.png" }).client.getProfile("NVDA")).resolves.toMatchObject({ logo: null });
  });

  it("surfaces a 403 without leaking the key", async () => {
    const { client } = clientReturning({ error: "You don't have access to this resource." }, 403);
    const error: unknown = await client.getQuote("NVDA").catch((e: unknown) => e);
    expect(error).toMatchObject({ status: 403 });
    expect((error as Error).message).not.toContain(TEST_KEY);
  });
});
