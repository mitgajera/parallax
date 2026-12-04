import type { ScaledUiMultiplier } from "@/lib/domain/types";

function assertValidMultiplier(value: number): number {
  if (!Number.isFinite(value) || value <= 0) throw new RangeError(`Invalid multiplier: ${value}`);
  return value;
}

export function activeMultiplier(multiplier: ScaledUiMultiplier | null, now: number): number {
  if (!multiplier) return 1;
  if (multiplier.next !== null && multiplier.nextEffectiveAt !== null && now >= multiplier.nextEffectiveAt) {
    return assertValidMultiplier(multiplier.next);
  }
  return assertValidMultiplier(multiplier.current);
}

export function rawToUiAmount(raw: string | bigint, decimals: number, multiplier = 1): number {
  if (!Number.isInteger(decimals) || decimals < 0) throw new RangeError(`Invalid decimals: ${decimals}`);
  assertValidMultiplier(multiplier);
  const value = typeof raw === "bigint" ? raw : BigInt(raw);
  if (value < 0n) throw new RangeError("Raw amount cannot be negative");
  const scale = 10n ** BigInt(decimals);
  const whole = Number(value / scale);
  const fraction = Number(value % scale) / Number(scale);
  return (whole + fraction) * multiplier;
}
