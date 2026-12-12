import { z } from "zod";

const driftReason = z.enum(["market_closed", "pre_market", "post_market", "stale_reference", "stale_token", "foreign_session", "implausible_gap"]);
const money = z.number().finite();

const positionSchema = z.object({
  mint: z.string(),
  rwaId: z.string(),
  ticker: z.string(),
  assetName: z.string(),
  tokenSymbol: z.string(),
  issuerName: z.string(),
  shares: z.number().finite().nonnegative(),
  pricePerShareUsd: money.nullable(),
  valueUsd: money.nullable(),
  realValueUsd: money.nullable(),
  carriedUsd: money.nullable(),
  gapPct: money.nullable(),
  verdict: z.enum(["premium", "drift"]).nullable(),
  driftReason: driftReason.nullable(),
  observedAt: z.number().nullable(),
});

const impostorSchema = z.object({
  mint: z.string(),
  symbol: z.string(),
  name: z.string(),
  amount: z.number().finite().nonnegative(),
  matchedBy: z.enum(["symbol", "name"]),
  lookalikeOf: z.array(z.object({ mint: z.string(), rwaId: z.string(), ticker: z.string(), tokenSymbol: z.string(), issuerName: z.string() })).min(1),
});

const markSchema = z.object({
  mint: z.string(),
  rwaId: z.string(),
  ticker: z.string(),
  tokenSymbol: z.string(),
  pricePerShareUsd: money.nullable(),
  gapPct: money.nullable(),
  verdict: z.enum(["premium", "drift"]).nullable(),
  observedAt: z.number().nullable(),
});

export const holdingsResponseSchema = z.object({
  owner: z.string(),
  positions: z.array(positionSchema),
  impostors: z.array(impostorSchema),
  summary: z.object({
    valueUsd: money,
    comparedValueUsd: money,
    realValueUsd: money,
    carriedUsd: money,
    pricedCount: z.number().int().nonnegative(),
    unpricedCount: z.number().int().nonnegative(),
  }),
  impostorCheck: z.enum(["complete", "partial", "unavailable"]),
  balanceSource: z.enum(["jupiter", "helius"]).default("jupiter"),
  balancesComplete: z.boolean().default(true),
  marks: z.array(markSchema).default([]),
  observedAt: z.number(),
});

export type HoldingsData = z.infer<typeof holdingsResponseSchema>;
export type PositionView = HoldingsData["positions"][number];
export type ImpostorView = HoldingsData["impostors"][number];
export type MarkView = HoldingsData["marks"][number];

export type HoldingsResult = { ok: true; data: HoldingsData } | { ok: false; message: string };

export async function requestHoldings(owner: string, marks: string[], signal?: AbortSignal): Promise<HoldingsResult> {
  let response: Response;
  try {
    response = await fetch("/api/holdings", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(marks.length ? { owner, marks } : { owner }),
      signal,
    });
  } catch {
    return { ok: false, message: "Couldn't reach Parallax. Check your connection and try again." };
  }
  const body: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    const error = body && typeof body === "object" && "error" in body && typeof body.error === "string" ? body.error : null;
    if (response.status === 429) return { ok: false, message: "Too many lookups. Wait a few seconds and try again." };
    if (response.status === 400 && error) return { ok: false, message: "That isn't a valid Solana wallet address." };
    return { ok: false, message: "Couldn't load this wallet right now. Try again shortly." };
  }
  const parsed = holdingsResponseSchema.safeParse(body);
  if (!parsed.success || parsed.data.owner !== owner) return { ok: false, message: "The wallet data looked wrong, so it isn't shown. Try again." };
  return { ok: true, data: parsed.data };
}
