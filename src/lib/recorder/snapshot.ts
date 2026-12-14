import type { SnapshotRow, StoredReference } from "@/lib/db/repo";
import type { Asset, DriftReason, GapVerdict, ReferenceQuote, SessionState } from "@/lib/domain/types";
import { classifyForeignGap, classifyGap, isForeignListing } from "@/lib/pricing/gap";
import { activeMultiplier } from "@/lib/pricing/units";
import type { PriceResult } from "@/lib/sources/jupiter/client";
import { isUsEquitySymbol, METAL_SYMBOLS, updatePriceChange, type PriceChange } from "./plan";

const MAX_CLOCK_SKEW_MS = 5 * 60 * 1000;

export function equityReferenceOf(asset: Asset): string | null {
  if (asset.assetClass === "commodity") return null;
  return isUsEquitySymbol(asset.referenceSymbol) ? asset.referenceSymbol : null;
}

export function foreignReferenceOf(asset: Asset, stock: { price: number; observedAt: number } | null, now: number): ReferenceQuote | null {
  if (asset.assetClass === "commodity" || !isForeignListing(asset.referenceSymbol) || !stock) return null;
  if (!(stock.price > 0) || !Number.isFinite(stock.observedAt) || stock.observedAt > now + MAX_CLOCK_SKEW_MS) return null;
  return { symbol: asset.referenceSymbol, price: stock.price, open: null, previousClose: null, observedAt: stock.observedAt, source: "jupiter" };
}

export function metalReferenceOf(asset: Asset): string | null {
  if (asset.assetClass !== "commodity") return null;
  return asset.referenceSymbol !== null && METAL_SYMBOLS.has(asset.referenceSymbol) ? asset.referenceSymbol : null;
}

export interface SnapshotInput {
  asset: Asset;
  mint: string;
  price: PriceResult;
  previousChange: PriceChange | undefined;
  session: SessionState;
  references: ReadonlyMap<string, StoredReference>;
  now: number;
}

export interface TokenSnapshot {
  row: SnapshotRow & { driftReason: DriftReason | null };
  change: PriceChange;
  actionable: boolean;
}

export function snapshotToken(input: SnapshotInput): TokenSnapshot {
  const { asset, price, session, now } = input;
  const change = updatePriceChange(input.previousChange, price.token.pricePerShareUsd, now);
  const symbol = equityReferenceOf(asset) ?? metalReferenceOf(asset);
  const foreign = symbol ? null : foreignReferenceOf(asset, price.stockReference, now);
  const reference = symbol ? (input.references.get(symbol) ?? null) : foreign;

  let verdict: GapVerdict | null = null;
  if (reference) {
    try {
      verdict = foreign
        ? classifyForeignGap({ tokenPricePerShareUsd: price.token.pricePerShareUsd, tokenObservedAt: change.changedAt, reference, now })
        : classifyGap({ tokenPricePerShareUsd: price.token.pricePerShareUsd, tokenObservedAt: change.changedAt, reference, session, now });
    } catch {
      verdict = null;
    }
  }
  // Coingecko onchain prices carry no last-trade time, so their freshness cannot be confirmed and they never count as tradable.
  if (verdict?.kind === "premium" && price.token.source !== "jupiter") {
    verdict = { kind: "drift", actionable: false, gapPct: verdict.gapPct, tokenPricePerShareUsd: verdict.tokenPricePerShareUsd, fairValue: verdict.reference.price, reason: "stale_token", reference: verdict.reference };
  }

  return {
    change,
    actionable: verdict?.actionable ?? false,
    row: {
      observedAt: now,
      mint: input.mint,
      rwaId: asset.rwaId,
      tokenPriceUsd: price.token.pricePerShareUsd,
      multiplier: price.token.multiplier ? activeMultiplier(price.token.multiplier, now) : null,
      liquidityUsd: price.token.liquidityUsd,
      stockRefPrice: price.stockReference?.price ?? null,
      referenceSymbol: reference?.symbol ?? null,
      referencePrice: reference?.price ?? null,
      referenceObservedAt: reference?.observedAt ?? null,
      referenceSource: reference?.source ?? null,
      referenceOpen: reference?.open ?? null,
      referencePreviousClose: reference?.previousClose ?? null,
      session: session.session,
      closedReason: session.closedReason,
      gapPct: verdict?.gapPct ?? null,
      verdict: verdict?.kind ?? null,
      driftReason: verdict?.kind === "drift" ? verdict.reason : null,
    },
  };
}
