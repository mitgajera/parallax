import { describe, expect, it } from "vitest";
import { formatAgo, formatCompactUsd, formatDuration, formatNyTime, formatPct, formatUsd, shortMint } from "./format";

describe("format", () => {
  it("formats prices with sensible precision", () => {
    expect(formatUsd(153.4321)).toBe("$153.43");
    expect(formatUsd(4210.5)).toBe("$4,210.50");
    expect(formatUsd(0.98765)).toBe("$0.9877");
    expect(formatUsd(null)).toBe("n/a");
    expect(formatUsd(Number.NaN)).toBe("n/a");
  });

  it("formats compact liquidity", () => {
    expect(formatCompactUsd(2_900_000)).toBe("$2.9M");
    expect(formatCompactUsd(48_200)).toBe("$48.2K");
    expect(formatCompactUsd(812.4)).toBe("$812");
    expect(formatCompactUsd(null)).toBe("n/a");
  });

  it("formats signed percentages with a true minus sign and no negative zero", () => {
    expect(formatPct(-2.068)).toBe("−2.07%");
    expect(formatPct(0.4)).toBe("+0.40%");
    expect(formatPct(-0.001)).toBe("0.00%");
    expect(formatPct(null)).toBe("n/a");
  });

  it("formats durations and relative times", () => {
    expect(formatDuration(14 * 3_600_000 + 22 * 60_000)).toBe("14h 22m");
    expect(formatDuration(2 * 86_400_000 + 3 * 3_600_000)).toBe("2d 3h");
    expect(formatDuration(5 * 60_000)).toBe("5m");
    expect(formatAgo(1_000, 31_000)).toBe("30s ago");
    expect(formatAgo(0, 90 * 60_000)).toBe("1h 30m ago");
  });

  it("formats New York time across DST", () => {
    expect(formatNyTime(Date.parse("2026-12-04T14:31:07Z"))).toBe("09:31:07 ET");
    expect(formatNyTime(Date.parse("2026-07-01T13:30:00Z"))).toBe("09:30:00 ET");
  });

  it("shortens mints", () => {
    expect(shortMint("Xsc9qvGR1efVDFGLrVsmkzv3qi45LTBjeUKSPmx9qEh")).toBe("Xsc9…9qEh");
  });
});
