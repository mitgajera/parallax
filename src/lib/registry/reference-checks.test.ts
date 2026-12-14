import { describe, expect, it } from "vitest";
import checks from "@/data/reference-checks.json";
import reviews from "@/data/reference-reviews.json";
import registry from "@/data/registry.json";
import type { Asset } from "@/lib/domain/types";
import { isUsEquitySymbol } from "@/lib/recorder/plan";

type Check = { symbol: string; status: string };
const checked = checks as Record<string, Check>;
const reviewed = reviews as Record<string, { symbol: string; reason: string }>;
const priced = (registry as Asset[]).filter((asset) => asset.assetClass !== "commodity" && isUsEquitySymbol(asset.referenceSymbol));

describe("reference symbol checks", () => {
  it("price most of the registry, so the checks below are not vacuous", () => {
    expect(priced.length).toBeGreaterThan(1000);
  });

  it("cover every US-priced stock and ETF in the registry with its current symbol", () => {
    const missing = priced.filter((asset) => checked[asset.rwaId]?.symbol !== asset.referenceSymbol || checked[asset.rwaId]?.status === "error");
    expect(missing.map((asset) => `${asset.rwaId}:${asset.referenceSymbol}`)).toEqual([]);
  });

  it("only keep results for priced assets with their current symbol", () => {
    const bySymbol = new Map(priced.map((asset) => [asset.rwaId, asset.referenceSymbol]));
    const stale = Object.entries(checked).filter(([rwaId, check]) => bySymbol.get(rwaId) !== check.symbol);
    expect(stale.map(([rwaId, check]) => `${rwaId}:${check.symbol}`)).toEqual([]);
  });

  it("leave no unexplained company-name mismatch on a priced asset", () => {
    const unresolved = priced.filter(
      (asset) => checked[asset.rwaId]?.status === "mismatch" && reviewed[asset.rwaId]?.symbol !== asset.referenceSymbol,
    );
    expect(unresolved.map((asset) => `${asset.rwaId}:${asset.referenceSymbol}`)).toEqual([]);
  });

  it("only review assets whose check is a mismatch on the same symbol", () => {
    for (const [rwaId, review] of Object.entries(reviewed)) {
      expect(checked[rwaId], rwaId).toMatchObject({ symbol: review.symbol, status: "mismatch" });
      expect(review.reason.length, rwaId).toBeGreaterThan(20);
    }
  });
});
