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

  it("only overrides assets that exist and keeps their reference null", () => {
    for (const rwaId of Object.keys(overrides)) {
      const asset = (registry as Array<{ rwaId: string; referenceSymbol: string | null }>).find((a) => a.rwaId === rwaId);
      expect(asset, rwaId).toBeDefined();
      expect(asset?.referenceSymbol).toBeNull();
    }
  });
});
