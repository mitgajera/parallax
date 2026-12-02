import type { ScaledUiMultiplier } from "@/lib/domain/types";

export function activeMultiplier(multiplier: ScaledUiMultiplier | null, now: number): number {
  if (!multiplier) return 1;
  if (multiplier.next !== null && multiplier.nextEffectiveAt !== null && now >= multiplier.nextEffectiveAt) {
    return multiplier.next;
  }
  return multiplier.current;
}

export function rawToUiAmount(raw: string | bigint, decimals: number, multiplier = 1): number {
  if (!Number.isInteger(decimals) || decimals < 0) throw new RangeError(`Invalid decimals: ${decimals}`);
  const value = typeof raw === "bigint" ? raw : BigInt(raw);
  if (value < 0n) throw new RangeError("Raw amount cannot be negative");
  const scale = 10n ** BigInt(decimals);
  const whole = Number(value / scale);
  const fraction = Number(value % scale) / Number(scale);
  return (whole + fraction) * multiplier;
}
