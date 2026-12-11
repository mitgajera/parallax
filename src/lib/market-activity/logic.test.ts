import { describe, expect, it } from "vitest";
import type { OnchainTrade, TopHolders } from "@/lib/sources/coingecko/onchain";
import { fixture } from "@/lib/sources/coingecko/test-utils";
import {
  HOUR_MS,
  hourlyHolderCounts,
  latestTradePrice,
  mergeTape,
  multiplierAt,
  parseHolders,
  parseTrades,
  priceTrades,
  resolveScaleMode,
  scaleCandles,
  toCandles,
  topShare,
} from "./logic";
import type { TapeTrade } from "./types";

const MINT = "Xsc9qvGR1efVDFGLrVsmkzv3qi45LTBjeUKSPmx9qEh";
const USDC = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
const TOKEN = { mint: MINT, symbol: "NVDAX", issuerName: "xStocks" };
const SIG = "4FNmSrgma9JNNSW7qZVyJTqbSPoM7Zomdf3ZANfVoCAYNvf3tPzAeYwf4GyJP4eKio77YXojs8b9zRUfGGyPJr9G";

function trade(over: Partial<OnchainTrade["attributes"]> = {}, id = "t1"): OnchainTrade {
  return {
    id,
    attributes: {
      pool_address: "pool",
      pool_dex: "orca",
      block_timestamp: "2026-12-11T11:41:26Z",
      tx_hash: SIG,
      kind: "buy",
      from_token_address: USDC,
      to_token_address: MINT,
      from_token_amount: "100",
      to_token_amount: "0.8",
      price_from_in_usd: "1",
      price_to_in_usd: "125",
      volume_in_usd: "100",
      is_anomalous: false,
      ...over,
    },
  };
}

describe("resolveScaleMode", () => {
  it("keeps the price when CoinGecko already quotes per share", () => {
    expect(resolveScaleMode(87.325, { tokenPriceUsd: 87.374, multiplier: 8 })).toBe("none");
  });

  it("divides by the multiplier when CoinGecko quotes the unscaled token", () => {
    expect(resolveScaleMode(594.687, { tokenPriceUsd: 59.569, multiplier: 10 })).toBe("multiplier");
    expect(resolveScaleMode(697.57, { tokenPriceUsd: 83.571, multiplier: 8 })).toBe("multiplier");
  });

  it("picks the closer fit when the multiplier is within 1% of one", () => {
    expect(resolveScaleMode(126.9, { tokenPriceUsd: 126.81, multiplier: 1.0028 })).toBe("none");
    expect(resolveScaleMode(127.17, { tokenPriceUsd: 126.81, multiplier: 1.0028 })).toBe("multiplier");
  });

  it("refuses to guess when both fits are plausible for a larger multiplier", () => {
    expect(resolveScaleMode(103, { tokenPriceUsd: 100, multiplier: 1.05 })).toBeNull();
  });

  it("treats a missing multiplier as one", () => {
    expect(resolveScaleMode(101, { tokenPriceUsd: 100, multiplier: null })).toBe("none");
  });

  it("returns null when nothing fits or inputs are missing", () => {
    expect(resolveScaleMode(300, { tokenPriceUsd: 100, multiplier: 1 })).toBeNull();
    expect(resolveScaleMode(null, { tokenPriceUsd: 100, multiplier: 1 })).toBeNull();
    expect(resolveScaleMode(100, null)).toBeNull();
    expect(resolveScaleMode(0, { tokenPriceUsd: 100, multiplier: 1 })).toBeNull();
    expect(resolveScaleMode(100, { tokenPriceUsd: 100, multiplier: 0 })).toBeNull();
  });
});

describe("multiplierAt", () => {
  const history = [
    { t: 1000, multiplier: 1.01 },
    { t: 2000, multiplier: 1.02 },
  ];
  it("uses the latest multiplier at or before the time", () => {
    expect(multiplierAt(history, 1500, 9)).toBe(1.01);
    expect(multiplierAt(history, 2000, 9)).toBe(1.02);
    expect(multiplierAt(history, 5000, 9)).toBe(1.02);
  });
  it("falls back to the earliest known, then the fallback", () => {
    expect(multiplierAt(history, 10, 9)).toBe(1.01);
    expect(multiplierAt([], 10, 9)).toBe(9);
  });
});

describe("parseTrades", () => {
  it("parses the CoinGecko fixture with side from the token direction", () => {
    const parsed = parseTrades(fixture<{ data: OnchainTrade[] }>("onchain-token-trades.json").data, TOKEN);
    expect(parsed).toHaveLength(5);
    expect(parsed[0]).toMatchObject({ side: "buy", dex: "orca", mint: MINT, issuerName: "xStocks" });
    expect(parsed[0].sizeUsd).toBeCloseTo(48.0667, 3);
    expect(parsed[0].tokenPriceUsd).toBeCloseTo(126.898, 2);
    const sell = parsed.find((t) => t.side === "sell")!;
    expect(sell.tokenPriceUsd).toBeGreaterThan(100);
  });

  it("drops anomalous, foreign, malformed and unsigned trades", () => {
    const parsed = parseTrades(
      [
        trade({ is_anomalous: true }, "a"),
        trade({ to_token_address: "Other1111111111111111111111111111111111111", from_token_address: USDC }, "b"),
        trade({ block_timestamp: "not a date" }, "c"),
        trade({ volume_in_usd: "-1" }, "d"),
        trade({ tx_hash: "<script>" }, "e"),
        trade({}, "ok"),
      ],
      TOKEN,
    );
    expect(parsed.map((t) => t.id)).toEqual(["ok"]);
  });

  it("reads the sell price from the from side and keeps a missing price as null", () => {
    const [sell] = parseTrades([trade({ kind: "sell", from_token_address: MINT, to_token_address: USDC, price_from_in_usd: "124", price_to_in_usd: "1" })], TOKEN);
    expect(sell).toMatchObject({ side: "sell", tokenPriceUsd: 124 });
    const [none] = parseTrades([trade({ price_to_in_usd: null })], TOKEN);
    expect(none.tokenPriceUsd).toBeNull();
  });
});

describe("priceTrades and latestTradePrice", () => {
  const parsed = parseTrades(
    [trade({ block_timestamp: "2026-12-11T11:00:00Z", price_to_in_usd: "800" }, "old"), trade({ block_timestamp: "2026-12-11T12:00:00Z", price_to_in_usd: "820" }, "new")],
    TOKEN,
  );
  it("takes the most recent trade price", () => {
    expect(latestTradePrice(parsed)).toBe(820);
    expect(latestTradePrice([])).toBeNull();
  });
  it("converts to per share with the multiplier or labels token price", () => {
    expect(priceTrades(parsed, "multiplier", 8).map((t) => [t.price, t.unit])).toEqual([
      [100, "share"],
      [102.5, "share"],
    ]);
    expect(priceTrades(parsed, "none", 8)[0]).toMatchObject({ price: 800, unit: "share" });
    expect(priceTrades(parsed, null, 8)[0]).toMatchObject({ price: 800, unit: "token" });
  });
});

describe("mergeTape", () => {
  const base: TapeTrade = { id: "x", t: 0, side: "buy", sizeUsd: 1, price: 1, unit: "share", mint: "A", symbol: "A", issuerName: "A", dex: null, txHash: SIG };
  it("merges issuers newest first, dedupes and limits", () => {
    const a = [{ ...base, id: "1", t: 10 }, { ...base, id: "2", t: 30 }];
    const b = [{ ...base, id: "1", t: 20, mint: "B" }, { ...base, id: "2", t: 30 }];
    const merged = mergeTape([a, b], 3);
    expect(merged.map((t) => `${t.mint}${t.id}@${t.t}`)).toEqual(["A2@30", "B1@20", "A1@10"]);
  });
});

describe("candles", () => {
  it("parses the fixture ascending in milliseconds", () => {
    const rows = fixture<{ data: { attributes: { ohlcv_list: [number, number, number, number, number, number][] } } }>("onchain-token-ohlcv.json").data.attributes.ohlcv_list;
    const candles = toCandles(rows);
    expect(candles).toHaveLength(5);
    expect(candles[0].t).toBe(1796972400000);
    expect(candles.every((c, i) => i === 0 || c.t > candles[i - 1].t)).toBe(true);
    expect(candles.every((c) => c.h >= c.l && c.h >= Math.max(c.o, c.c) - 1e-9)).toBe(true);
  });

  it("drops invalid rows and duplicate times keep the last", () => {
    const candles = toCandles([
      [2, 1, 2, 1, 1.5, 10],
      [1, 0, 2, 1, 1, 1],
      [3, 1, 0.5, 1, 1, 1],
      [4, 1, 2, 1, 1, Number.NaN],
      [2, 1, 3, 1, 2, 5],
    ]);
    expect(candles).toEqual([{ t: 2000, o: 1, h: 3, l: 1, c: 2, v: 5 }]);
  });

  it("scales each candle by the multiplier active in its hour", () => {
    const candles = [
      { t: 0, o: 10, h: 12, l: 8, c: 10, v: 1 },
      { t: 2 * HOUR_MS, o: 22, h: 22, l: 22, c: 22, v: 1 },
    ];
    const history = [
      { t: 0, multiplier: 1 },
      { t: 2 * HOUR_MS, multiplier: 2 },
    ];
    expect(scaleCandles(candles, "multiplier", history, 5).map((c) => c.c)).toEqual([10, 11]);
    expect(scaleCandles(candles, "none", history, 5)).toBe(candles);
    expect(scaleCandles(candles, null, history, 5)).toBe(candles);
  });
});

describe("holders", () => {
  it("parses top holders and computes top 10 concentration", () => {
    const top = fixture<{ data: { attributes: TopHolders } }>("onchain-top-holders.json").data.attributes;
    const rows = parseHolders(top);
    expect(rows).toHaveLength(10);
    expect(rows[0]).toMatchObject({ rank: 1, pct: 14.6415, label: null });
    expect(rows[0].valueUsd).toBeCloseTo(12145285.67, 2);
    expect(topShare(rows)).toBeCloseTo(65.3702, 3);
  });

  it("skips invalid percentages, sorts by rank and caps the share", () => {
    const rows = parseHolders({
      last_updated_at: null,
      holders: [
        { rank: 2, address: "b", label: null, amount: "1", percentage: "70", value: "x" as never },
        { rank: 1, address: "a", label: "LP", amount: "1", percentage: "60", value: "5" },
        { rank: 3, address: "c", label: null, amount: "1", percentage: "120", value: "5" },
      ],
    });
    expect(rows.map((r) => r.address)).toEqual(["a", "b"]);
    expect(rows[1].valueUsd).toBeNull();
    expect(topShare(rows)).toBe(100);
    expect(topShare([])).toBeNull();
  });

  it("keeps the last holder count per hour in time order", () => {
    const points = hourlyHolderCounts([
      ["2026-12-04T12:30:00Z", 12],
      ["2026-12-04T11:10:00Z", 10],
      ["2026-12-04T11:50:00Z", 11],
      ["bad", 5],
      ["2026-12-04T13:00:00Z", -1],
    ]);
    expect(points).toEqual([
      { t: Date.parse("2026-12-04T11:50:00Z"), count: 11 },
      { t: Date.parse("2026-12-04T12:30:00Z"), count: 12 },
    ]);
  });
});
