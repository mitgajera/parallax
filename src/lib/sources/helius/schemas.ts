import { z } from "zod";

const BASE58 = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

const rawBalance = z.union([z.number().int().nonnegative(), z.string().regex(/^\d{1,40}$/)]);

export const dasAssetSchema = z.object({
  id: z.string().max(64),
  token_info: z
    .object({
      balance: rawBalance.nullish(),
      decimals: z.number().int().nonnegative().max(30).nullish(),
      token_program: z.string().max(64).nullish(),
    })
    .nullish(),
});

export const searchAssetsResponseSchema = z.union([
  z.object({
    result: z.object({
      items: z.array(z.unknown()).max(1000),
    }),
  }),
  z.object({ error: z.object({ code: z.number().optional(), message: z.string().max(500).optional() }) }),
]);

export const webhookSchema = z.object({
  webhookID: z.string().min(1).max(128),
  webhookURL: z.string().max(2048),
  webhookType: z.string().max(64).optional(),
  transactionTypes: z.array(z.string().max(64)).max(200).optional(),
  accountAddresses: z.array(z.string().max(64)).max(100_000).optional(),
  authHeader: z.string().max(512).nullish(),
});

export const webhookListSchema = z.array(webhookSchema).max(1000);

export const SIGNATURE = /^[1-9A-HJ-NP-Za-km-z]{64,88}$/;
export const ADDRESS = BASE58;

const address = z.string().max(64);

export const tokenTransferSchema = z.object({
  fromUserAccount: address.nullish(),
  toUserAccount: address.nullish(),
  mint: address,
  tokenAmount: z.number().finite().nonnegative().nullish(),
});

export const tokenBalanceChangeSchema = z.object({
  userAccount: address,
  mint: address,
  rawTokenAmount: z.object({
    tokenAmount: z.string().regex(/^-?\d{1,40}$/),
    decimals: z.number().int().nonnegative().max(30),
  }),
});

export const enhancedTransactionSchema = z.object({
  signature: z.string().regex(SIGNATURE),
  timestamp: z.number().int().nonnegative(),
  feePayer: address,
  type: z.string().max(64).nullish(),
  source: z.string().max(64).nullish(),
  transactionError: z.unknown().optional(),
  tokenTransfers: z.array(tokenTransferSchema).max(200).nullish(),
  accountData: z
    .array(z.object({ tokenBalanceChanges: z.array(tokenBalanceChangeSchema).max(200).nullish() }))
    .max(512)
    .nullish(),
  events: z.object({ swap: z.unknown().optional() }).nullish(),
});

export type EnhancedTransaction = z.infer<typeof enhancedTransactionSchema>;
