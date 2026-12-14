import { z } from "zod";

export const quoteSchema = z.object({
  c: z.number(),
  d: z.number().nullable(),
  dp: z.number().nullable(),
  h: z.number(),
  l: z.number(),
  o: z.number(),
  pc: z.number(),
  t: z.number().int().nonnegative(),
});

export const marketStatusSchema = z.object({
  exchange: z.string(),
  holiday: z.string().nullable(),
  isOpen: z.boolean(),
  session: z.string().nullable(),
  t: z.number().int().nonnegative(),
  timezone: z.string(),
});

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

export const marketHolidaySchema = z.object({
  data: z.array(
    z.object({
      eventName: z.string(),
      atDate: isoDate,
      tradingHour: z.union([z.literal(""), z.string().regex(/^\d{2}:\d{2}-\d{2}:\d{2}$/)]),
    }),
  ),
  timezone: z.string(),
});

export const earningsSchema = z.object({
  earningsCalendar: z.array(
    z.object({
      symbol: z.string().min(1),
      date: isoDate,
      hour: z.string().nullish(),
    }),
  ),
});

export const profileSchema = z.object({
  name: z.string().optional(),
  ticker: z.string().optional(),
  exchange: z.string().optional(),
  logo: z.string().optional(),
});
