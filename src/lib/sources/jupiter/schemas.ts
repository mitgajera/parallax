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

export const priceResponseSchema = z.record(z.string(), z.unknown());

export const orderErrorSchema = z
  .object({
    error: z.string().optional(),
    errorCode: z.union([z.string(), z.number()]).optional(),
    errorMessage: z.string().optional(),
  })
  .refine((body) => body.error !== undefined || body.errorCode !== undefined || body.errorMessage !== undefined);

export const orderSchema = z.union([
  z.object({
    inputMint: z.string(),
    outputMint: z.string(),
    inAmount: rawAmount,
    outAmount: rawAmount,
    otherAmountThreshold: rawAmount.nullish(),
    inUsdValue: z.number(),
    outUsdValue: z.number(),
    feeBps: z.number(),
    router: z.string(),
  }),
  orderErrorSchema,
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

export const takerOrderSchema = z.object({
  inputMint: z.string(),
  outputMint: z.string(),
  inAmount: rawAmount,
  outAmount: rawAmount,
  otherAmountThreshold: rawAmount.nullish(),
  inUsdValue: z.number(),
  outUsdValue: z.number(),
  feeBps: z.number(),
  router: z.string(),
  requestId: z.string().min(1).max(256),
  transaction: z.string().nullable(),
  taker: z.string().nullish(),
  errorCode: z.union([z.number(), z.string()]).nullish(),
});

export const executeResponseSchema = z.object({
  status: z.enum(["Success", "Failed"]),
  signature: z.string().nullish(),
  code: z.number().int(),
  inputAmountResult: z.string().regex(/^\d{1,30}$/).nullish(),
  outputAmountResult: z.string().regex(/^\d{1,30}$/).nullish(),
});

export const holdingsResponseSchema = z.object({
  tokens: z.record(
    z.string(),
    z.array(
      z.object({
        amount: rawAmount,
        decimals: z.number().int().nonnegative().max(30),
        programId: z.string().optional(),
      }),
    ),
  ),
});

export const taggedTokensSchema = z.array(
  z.object({
    id: z.string().min(1),
    symbol: z.string(),
    name: z.string(),
    tags: z.array(z.string()).nullish(),
    isVerified: z.boolean().nullish(),
    liquidity: z.number().nullish(),
    dev: z.string().regex(/^[1-9A-HJ-NP-Za-km-z]{32,44}$/).nullish(),
  }),
);
