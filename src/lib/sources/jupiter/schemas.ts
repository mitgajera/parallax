import { z } from "zod";

const isoTimestamp = z.string().refine((value) => !Number.isNaN(Date.parse(value)), "Invalid ISO timestamp");
const rawAmount = z.string().regex(/^\d+$/);

export const priceEntrySchema = z.object({
  usdPrice: z.number(),
  blockId: z.number().nullish(),
  decimals: z.number().int().nonnegative(),
  priceChange24h: z.number().nullish(),
  liquidity: z.number().nullish(),
  createdAt: z.string().nullish(),
  stockData: z
    .object({
      id: z.string(),
      price: z.number(),
      mcap: z.number().nullish(),
      updatedAt: isoTimestamp,
    })
    .nullish(),
  scaledUiConfig: z
    .object({
      multiplier: z.number().positive(),
      newMultiplier: z.number().positive().nullish(),
      newMultiplierEffectiveAt: isoTimestamp.nullish(),
    })
    .nullish(),
});

export const priceResponseSchema = z.record(z.string(), priceEntrySchema);

export const orderSchema = z.union([
  z.object({
    inputMint: z.string(),
    outputMint: z.string(),
    inAmount: rawAmount,
    outAmount: rawAmount,
    inUsdValue: z.number(),
    outUsdValue: z.number(),
    feeBps: z.number(),
    router: z.string(),
  }),
  z
    .object({
      error: z.string().optional(),
      errorCode: z.union([z.string(), z.number()]).optional(),
      errorMessage: z.string().optional(),
    })
    .refine((body) => body.error !== undefined || body.errorCode !== undefined || body.errorMessage !== undefined),
]);

export const searchResponseSchema = z.array(
  z.object({
    id: z.string().min(1),
    symbol: z.string(),
    name: z.string(),
    decimals: z.number().int().nonnegative().optional(),
    tags: z.array(z.string()).nullish(),
    isVerified: z.boolean().nullish(),
  }),
);
