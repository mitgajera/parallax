import { describe, expect, it } from "vitest";
import registry from "@/data/registry.json";
import overrides from "@/data/reference-overrides.json";
import { listedAsOf } from "./listed";

describe("listedAsOf", () => {
  it("names the listing only for overridden pre-IPO assets", () => {
    expect(listedAsOf("spacex-pre-ipo")).toBe("SPCX");
    expect(listedAsOf("anthropic-pre-ipo")).toBe("ANT");
    expect(listedAsOf("nvidia")).toBeNull();
  });

  it("only overrides assets that exist and applies each override to the registry", () => {
    for (const [rwaId, override] of Object.entries(overrides as Record<string, { referenceSymbol: string | null; listedAs?: string }>)) {
      const asset = (registry as Array<{ rwaId: string; referenceSymbol: string | null }>).find((a) => a.rwaId === rwaId);
      expect(asset, rwaId).toBeDefined();
      expect(asset?.referenceSymbol, rwaId).toBe(override.referenceSymbol);
      if (override.listedAs) expect(override.referenceSymbol, rwaId).toBeNull();
    }
  });
});
