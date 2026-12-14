import type { z } from "zod";
import type { MarketHoliday, ReferenceQuote } from "@/lib/domain/types";
import { serverEnv } from "@/lib/env";
import { fetchJson } from "@/lib/sources/http";
import { createRateLimiter, type RateLimiter } from "@/lib/sources/rate-limit";
import { earningsSchema, marketHolidaySchema, marketStatusSchema, profileSchema, quoteSchema } from "./schemas";

export const FINNHUB_BASE_URL = "https://finnhub.io/api/v1";
export const FINNHUB_MIN_INTERVAL_MS = 1100;
// The recorder spends its per-minute allowance in a short burst and enforces the 60-a-minute cap itself.
export const FINNHUB_BURST_INTERVAL_MS = 250;

export type EarningsTiming = "bmo" | "amc" | "dmh";

export interface EarningsEvent {
  symbol: string;
  date: string;
  timing: EarningsTiming | null;
}

export interface MarketStatus {
  exchange: string;
  isOpen: boolean;
  session: string | null;
  holiday: string | null;
  timezone: string;
  observedAt: number;
}

export interface CompanyProfile {
  name: string;
  ticker: string;
  exchange: string;
  logo: string | null;
}

export interface FinnhubClient {
  getQuote(symbol: string): Promise<ReferenceQuote | null>;
  getMarketStatus(): Promise<MarketStatus>;
  getHolidays(): Promise<MarketHoliday[]>;
  getEarnings(from: string, to: string): Promise<EarningsEvent[]>;
  getProfile(symbol: string): Promise<CompanyProfile | null>;
}

export interface FinnhubClientOptions {
  apiKey: string;
  fetchImpl?: typeof fetch;
  rateLimiter?: RateLimiter;
  quoteTimeoutMs?: number;
  quoteRetries?: number;
}

const SYMBOL_PATTERN = /^[A-Za-z0-9.\-:]{1,20}$/;
const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const EARNINGS_TIMINGS = new Set<string>(["bmo", "amc", "dmh"]);

function assertSymbol(symbol: string): void {
  if (!SYMBOL_PATTERN.test(symbol)) throw new RangeError(`Invalid symbol: ${JSON.stringify(symbol)}`);
}

function positiveOrNull(value: number): number | null {
  return value > 0 ? value : null;
}

export function parseTradingHours(tradingHour: string): MarketHoliday["tradingHours"] {
  if (tradingHour === "") return null;
  const [open, close] = tradingHour.split("-");
  return { open, close };
}

function minutesOf(hhmm: string): number {
  const [hours, minutes] = hhmm.split(":").map(Number);
  return hours * 60 + minutes;
}

function isUsableHalfDay(hours: NonNullable<MarketHoliday["tradingHours"]>): boolean {
  const open = minutesOf(hours.open);
  const close = minutesOf(hours.close);
  return open >= 4 * 60 && open < close && close <= 17 * 60;
}

export function toHolidays(data: z.infer<typeof marketHolidaySchema>["data"]): MarketHoliday[] {
  const byDate = new Map<string, MarketHoliday>();
  for (const entry of data) {
    const holiday: MarketHoliday = { date: entry.atDate, tradingHours: parseTradingHours(entry.tradingHour) };
    if (holiday.tradingHours && !isUsableHalfDay(holiday.tradingHours)) continue;
    const existing = byDate.get(entry.atDate);
    // A full closure wins over a half day if the feed ever lists both for one date.
    if (!existing || holiday.tradingHours === null) byDate.set(entry.atDate, holiday);
  }
  return [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date));
}

export function createFinnhubClient(options: FinnhubClientOptions): FinnhubClient {
  const { apiKey, fetchImpl, rateLimiter = createRateLimiter(FINNHUB_MIN_INTERVAL_MS), quoteTimeoutMs, quoteRetries } = options;
  if (!apiKey) throw new Error("Finnhub API key is required");

  function get<S extends z.ZodType>(path: string, params: Record<string, string>, schema: S, limits: { timeoutMs?: number; retries?: number } = {}): Promise<z.infer<S>> {
    const url = `${FINNHUB_BASE_URL}${path}?${new URLSearchParams(params).toString()}`;
    return rateLimiter.schedule(() => fetchJson(url, { schema, fetchImpl, headers: { "X-Finnhub-Token": apiKey }, ...limits }));
  }

  return {
    async getQuote(symbol) {
      assertSymbol(symbol);
      const quote = await get("/quote", { symbol }, quoteSchema, { timeoutMs: quoteTimeoutMs, retries: quoteRetries });
      if (!(quote.c > 0) || !(quote.t > 0)) return null;
      return {
        symbol,
        price: quote.c,
        open: positiveOrNull(quote.o),
        previousClose: positiveOrNull(quote.pc),
        observedAt: quote.t * 1000,
        source: "finnhub",
      };
    },

    async getMarketStatus() {
      const status = await get("/stock/market-status", { exchange: "US" }, marketStatusSchema);
      return {
        exchange: status.exchange,
        isOpen: status.isOpen,
        session: status.session,
        holiday: status.holiday,
        timezone: status.timezone,
        observedAt: status.t * 1000,
      };
    },

    async getHolidays() {
      const response = await get("/stock/market-holiday", { exchange: "US" }, marketHolidaySchema);
      return toHolidays(response.data);
    },

    async getEarnings(from, to) {
      if (!DATE_PATTERN.test(from) || !DATE_PATTERN.test(to)) throw new RangeError("Dates must be YYYY-MM-DD");
      const response = await get("/calendar/earnings", { from, to }, earningsSchema);
      return response.earningsCalendar.map((entry) => ({
        symbol: entry.symbol,
        date: entry.date,
        timing: entry.hour && EARNINGS_TIMINGS.has(entry.hour) ? (entry.hour as EarningsTiming) : null,
      }));
    },

    async getProfile(symbol) {
      assertSymbol(symbol);
      const profile = await get("/stock/profile2", { symbol }, profileSchema);
      if (!profile.ticker || !profile.name) return null;
      const logo = profile.logo && profile.logo.startsWith("https://") ? profile.logo : null;
      return { name: profile.name, ticker: profile.ticker, exchange: profile.exchange ?? "", logo };
    },
  };
}

let shared: FinnhubClient | null = null;

export function finnhubClient(): FinnhubClient {
  shared ??= createFinnhubClient({ apiKey: serverEnv().FINNHUB_API_KEY, rateLimiter: createRateLimiter(FINNHUB_BURST_INTERVAL_MS), quoteTimeoutMs: 4_000, quoteRetries: 0 });
  return shared;
}
