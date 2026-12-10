import { describe, expect, it } from "vitest";
import type { Asset } from "@/lib/domain/types";
import { MAX_RESULTS, PAGES, paletteIndex, searchPalette } from "./search";

const assets: Asset[] = [
  {
    rwaId: "nvidia",
    name: "Nvidia",
    ticker: "NVDA",
    assetClass: "stock",
    referenceSymbol: "NVDA",
    tokens: [
      { coinId: "a", symbol: "NVDAx", issuerId: "x", issuerName: "xStocks", mint: "MintNvdaX" },
      { coinId: "b", symbol: "NVDAon", issuerId: "o", issuerName: "Ondo Finance", mint: "MintNvdaOn" },
    ],
  },
  { rwaId: "tesla", name: "Tesla", ticker: "TSLA", assetClass: "stock", referenceSymbol: "TSLA", tokens: [{ coinId: "c", symbol: "TSLAx", issuerId: "x", issuerName: "xStocks", mint: "MintTsla" }] },
  { rwaId: "no-ref", name: "Private Co", ticker: "PRIV", assetClass: "stock", referenceSymbol: null, tokens: [] },
];
const index = paletteIndex(assets);

describe("paletteIndex", () => {
  it("keeps only assets with a reference, in a compact shape", () => {
    expect(index).toEqual([
      ["nvidia", "NVDA", "Nvidia", [["MintNvdaX", "NVDAx", "xStocks"], ["MintNvdaOn", "NVDAon", "Ondo Finance"]]],
      ["tesla", "TSLA", "Tesla", [["MintTsla", "TSLAx", "xStocks"]]],
    ]);
  });
});

describe("searchPalette", () => {
  it("shows the pages for an empty query", () => {
    expect(searchPalette("  ", index)).toEqual(PAGES);
  });

  it("puts the exact ticker first, then its tokens to trade or alert on", () => {
    const results = searchPalette("nvda", index).map((item) => item.id);
    expect(results[0]).toBe("asset:nvidia");
    expect(results).not.toContain("trade:MintNvdaX");
  });

  it("offers trade and alert actions when the query names a token", () => {
    const results = searchPalette("NVDAx", index);
    expect(results.slice(0, 2)).toEqual([
      { id: "trade:MintNvdaX", kind: "trade", label: "Trade NVDAx", hint: "xStocks · Nvidia", href: "/trade/MintNvdaX" },
      { id: "alert:MintNvdaX", kind: "alert", label: "Alert on NVDAx", hint: "xStocks · Telegram", href: "/alerts?mint=MintNvdaX" },
    ]);
  });

  it("matches names and pages, ignoring case and punctuation", () => {
    expect(searchPalette("tes", index)[0].id).toBe("asset:tesla");
    expect(searchPalette("weekend", index)[0].href).toBe("/weekend");
    expect(searchPalette("issuer", index).map((item) => item.href)).toContain("/issuers");
    expect(searchPalette("zzzz", index)).toEqual([]);
  });

  it("caps the result count", () => {
    const many = paletteIndex(
      Array.from({ length: 40 }, (_, i) => ({ ...assets[1], rwaId: `t${i}`, ticker: `TS${i}`, tokens: [] })),
    );
    expect(searchPalette("ts", many)).toHaveLength(MAX_RESULTS);
  });
});
