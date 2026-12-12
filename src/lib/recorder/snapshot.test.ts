import { describe, expect, it } from "vitest";
import type { StoredReference } from "@/lib/db/repo";
import type { Asset, GapVerdict, MarketHoliday, ReferenceQuote, SessionState } from "@/lib/domain/types";
import { classifyForeignGap, classifyGap } from "@/lib/pricing/gap";
import { activeMultiplier } from "@/lib/pricing/units";
import { sessionFor } from "@/lib/session";
import type { PriceResult } from "@/lib/sources/jupiter/client";
import { updatePriceChange, type PriceChange } from "./plan";
import { equityReferenceOf, foreignReferenceOf, metalReferenceOf, snapshotToken, type SnapshotInput } from "./snapshot";

const OPEN = Date.parse("2026-12-03T16:00:00Z");
const SATURDAY = Date.parse("2026-12-05T16:00:00Z");
const HOLIDAYS: MarketHoliday[] = [{ date: "2026-12-25", tradingHours: null }];
const NVDAX = "Xsc9qvGR1efVDFGLrVsmkzv3qi45LTBjeUKSPmx9qEh";
const NVDAON = "gEGtLTPNQ7jcg25zTetkbmF7teoDLcrfTnQfmn2ondo";
const GOLD = "XsDoVfqeBukxuZHWhdvWHBhgEHjGNst4MLodqsJHzoB";
const HK = "So11111111111111111111111111111111111111112";
const PENDING_AT = Date.parse("2026-12-03T18:00:00Z");

const nvidia: Asset = { rwaId: "nvidia", name: "Nvidia", ticker: "NVDA", assetClass: "stock", referenceSymbol: "NVDA", tokens: [] };
const gold: Asset = { rwaId: "gold", name: "Gold", ticker: "GOLD", assetClass: "commodity", referenceSymbol: "XAU", tokens: [] };
const tencent: Asset = { rwaId: "tencent", name: "Tencent", ticker: "700", assetClass: "stock", referenceSymbol: "700.HK", tokens: [] };

function price(mint: string, usd: number, now: number, extra: Partial<PriceResult["token"]> = {}, stock: PriceResult["stockReference"] = null): PriceResult {
  return {
    token: { mint, pricePerShareUsd: usd, multiplier: null, decimals: 8, liquidityUsd: 1_000_000, observedAt: now, source: "jupiter", ...extra },
    stockReference: stock,
  };
}

function reference(symbol: string, value: number, observedAt: number, fetchedAt: number): StoredReference {
  return { symbol, price: value, open: value - 1, previousClose: value - 2, observedAt, source: symbol === "XAU" ? "coingecko_rates" : "finnhub", fetchedAt };
}

// The recorder's per-token loop as it was before extraction, kept verbatim as the oracle.
function legacy(input: SnapshotInput) {
  const { asset, price: p, now, session } = input;
  const change = updatePriceChange(input.previousChange, p.token.pricePerShareUsd, now);
  const symbol = equityReferenceOf(asset) ?? metalReferenceOf(asset);
  const foreign = symbol ? null : foreignReferenceOf(asset, p.stockReference, now);
  const ref: ReferenceQuote | null = symbol ? (input.references.get(symbol) ?? null) : foreign;
  let verdict: GapVerdict | null = null;
  if (ref) {
    try {
      verdict = foreign
        ? classifyForeignGap({ tokenPricePerShareUsd: p.token.pricePerShareUsd, tokenObservedAt: change.changedAt, reference: ref, now })
        : classifyGap({ tokenPricePerShareUsd: p.token.pricePerShareUsd, tokenObservedAt: change.changedAt, reference: ref, session, now });
    } catch {
      verdict = null;
    }
  }
  return {
    change,
    actionable: verdict?.actionable ?? false,
    row: {
      observedAt: now,
      mint: input.mint,
      rwaId: asset.rwaId,
      tokenPriceUsd: p.token.pricePerShareUsd,
      multiplier: p.token.multiplier ? activeMultiplier(p.token.multiplier, now) : null,
      liquidityUsd: p.token.liquidityUsd,
      stockRefPrice: p.stockReference?.price ?? null,
      referenceSymbol: ref?.symbol ?? null,
      referencePrice: ref?.price ?? null,
      referenceObservedAt: ref?.observedAt ?? null,
      referenceSource: ref?.source ?? null,
      referenceOpen: ref?.open ?? null,
      referencePreviousClose: ref?.previousClose ?? null,
      session: session.session,
      closedReason: session.closedReason,
      gapPct: verdict?.gapPct ?? null,
      verdict: verdict?.kind ?? null,
      driftReason: verdict?.kind === "drift" ? verdict.reason : null,
    },
  };
}

function input(asset: Asset, mint: string, p: PriceResult, now: number, refs: StoredReference[], previousChange?: PriceChange): SnapshotInput {
  const session: SessionState = sessionFor(asset.assetClass, now, HOLIDAYS);
  return { asset, mint, price: p, previousChange, session, references: new Map(refs.map((r) => [r.symbol, r])), now };
}

const pending = { current: 1.0017, next: 1.0028, nextEffectiveAt: PENDING_AT };
const nvda = (now: number) => reference("NVDA", 156.67, now - 30_000, now - 30_000);

const FIXTURES: Record<string, SnapshotInput> = {
  "multiplier token, open market": input(nvidia, NVDAX, price(NVDAX, 153.43, OPEN, { multiplier: { current: 1.0028, next: null, nextEffectiveAt: null } }), OPEN, [nvda(OPEN)]),
  "pending multiplier before it takes effect": input(nvidia, NVDAX, price(NVDAX, 153.43, OPEN, { multiplier: pending }), OPEN, [nvda(OPEN)]),
  "pending multiplier after it takes effect": input(nvidia, NVDAX, price(NVDAX, 153.43, PENDING_AT + 60_000, { multiplier: pending }), PENDING_AT + 60_000, [nvda(PENDING_AT + 60_000)]),
  "closed market drift": input(nvidia, NVDAX, price(NVDAX, 153.43, SATURDAY), SATURDAY, [reference("NVDA", 156.67, SATURDAY - 86_400_000, SATURDAY - 600_000)]),
  "missing reference": input(nvidia, NVDAON, price(NVDAON, 157.1, OPEN), OPEN, []),
  "stale token price": input(nvidia, NVDAX, price(NVDAX, 153.43, OPEN), OPEN, [nvda(OPEN)], { price: 153.43, changedAt: OPEN - 20 * 60_000 }),
  "stale reference": input(nvidia, NVDAX, price(NVDAX, 153.43, OPEN), OPEN, [reference("NVDA", 156.67, OPEN - 30 * 60_000, OPEN - 30 * 60_000)]),
  "implausible gap": input(nvidia, NVDAX, price(NVDAX, 15.343, OPEN), OPEN, [nvda(OPEN)]),
  "metal reference": input(gold, GOLD, price(GOLD, 4210, OPEN), OPEN, [reference("XAU", 4201.68, OPEN - 60_000, OPEN - 60_000)]),
  "foreign listing": input(tencent, HK, price(HK, 44.5, OPEN, {}, { price: 44.32, observedAt: OPEN - 60_000 }), OPEN, []),
};

describe("snapshotToken", () => {
  it.each(Object.entries(FIXTURES))("matches the recorder's original per-token math: %s", (_, fixture) => {
    expect(snapshotToken(fixture)).toEqual(legacy(fixture));
  });

  it("prices per share with the active multiplier and switches at newMultiplierEffectiveAt", () => {
    expect(snapshotToken(FIXTURES["pending multiplier before it takes effect"]).row.multiplier).toBe(1.0017);
    expect(snapshotToken(FIXTURES["pending multiplier after it takes effect"]).row.multiplier).toBe(1.0028);
  });

  it("never makes a CoinGecko-priced token tradable, since its freshness cannot be confirmed", () => {
    const fixture = FIXTURES["multiplier token, open market"];
    const coingecko = { ...fixture, price: { ...fixture.price, token: { ...fixture.price.token, source: "coingecko" as const } } };
    const result = snapshotToken(coingecko);
    expect(result.actionable).toBe(false);
    expect(result.row).toMatchObject({ verdict: "drift", driftReason: "stale_token", session: "open" });
    expect(result.row.gapPct).toBe(snapshotToken(fixture).row.gapPct);
  });

  it("is tradable only while the reference market is open and both prices are fresh", () => {
    const open = snapshotToken(FIXTURES["multiplier token, open market"]);
    expect(open.row).toMatchObject({ verdict: "premium", driftReason: null, session: "open" });
    expect(open.row.gapPct).toBeCloseTo((153.43 / 156.67 - 1) * 100, 12);
    expect(open.actionable).toBe(true);
    expect(snapshotToken(FIXTURES["closed market drift"]).row).toMatchObject({ verdict: "drift", driftReason: "market_closed" });
    expect(snapshotToken(FIXTURES["stale token price"]).row).toMatchObject({ verdict: "drift", driftReason: "stale_token" });
    expect(snapshotToken(FIXTURES["stale reference"]).row).toMatchObject({ verdict: "drift", driftReason: "stale_reference" });
    expect(snapshotToken(FIXTURES["implausible gap"]).row).toMatchObject({ verdict: "drift", driftReason: "implausible_gap" });
    expect(snapshotToken(FIXTURES["foreign listing"]).row).toMatchObject({ verdict: "drift", driftReason: "foreign_session", referenceSource: "jupiter" });
  });

  it("leaves gap fields null when there is no reference", () => {
    const { row, actionable } = snapshotToken(FIXTURES["missing reference"]);
    expect(row).toMatchObject({ tokenPriceUsd: 157.1, gapPct: null, verdict: null, driftReason: null, referencePrice: null });
    expect(actionable).toBe(false);
  });

  it("keeps the previous change time while the price is unchanged and resets it when the price moves", () => {
    expect(snapshotToken(FIXTURES["stale token price"]).change).toEqual({ price: 153.43, changedAt: OPEN - 20 * 60_000 });
    const moved = { ...FIXTURES["stale token price"], previousChange: { price: 150, changedAt: OPEN - 20 * 60_000 } };
    expect(snapshotToken(moved).change).toEqual({ price: 153.43, changedAt: OPEN });
  });
});
