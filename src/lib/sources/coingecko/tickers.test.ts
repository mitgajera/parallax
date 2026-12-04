import { describe, expect, it } from "vitest";
import { rwaTickerSchema, type RwaTicker } from "./client";
import { isContractAddress, normalizeTickers } from "./tickers";
import { fixture } from "./test-utils";

const raw = fixture<{ tickers: unknown[] }>("rwa-nvidia-tickers.json").tickers.map((t) => rwaTickerSchema.parse(t));
const XSTOCK = "Xsc9qvGR1efVDFGLrVsmkzv3qi45LTBjeUKSPmx9qEh";
const BACKPACK = "NVDAVuiB7hwd3m5Wa1JuHNovPaPG6BH1QNztbKFxNjv";
const mints = new Map([
  [XSTOCK, "nvidia-xstock"],
  [BACKPACK, "nvidia-backpack-securities"],
  ["gEGtLTPNQ7jcg25zTetkbmF7teoDLcrfTnQfmn2ondo", "nvidia-ondo-tokenized-stock"],
]);

describe("normalizeTickers", () => {
  const tickers = normalizeTickers(raw, mints);

  it("classifies CEX and DEX venues", () => {
    expect(tickers.find((t) => t.venueId === "binance")).toMatchObject({
      kind: "cex",
      onSolana: false,
      mint: null,
      coinId: "nvidia-bstocks",
      base: "NVDAB",
      target: "USDT",
    });
    expect(tickers.find((t) => t.venueId === "aero-slipstream-base")).toMatchObject({ kind: "dex", onSolana: false, mint: null });
  });

  it("matches upper-cased Solana addresses to registry mints with their original casing", () => {
    const solana = tickers.filter((t) => t.onSolana);
    expect(solana.length).toBeGreaterThanOrEqual(5);
    for (const t of solana) {
      expect(t.kind).toBe("dex");
      expect([XSTOCK, BACKPACK]).toContain(t.mint);
    }
    const raydium = tickers.find((t) => t.venueId === "raydium-clmm" && t.mint === XSTOCK)!;
    expect(raydium).toMatchObject({ coinId: "nvidia-xstock", base: XSTOCK.toUpperCase(), isStale: false, isAnomaly: false });
    expect(raydium.spreadPct).toBeGreaterThan(0);
    expect(raydium.depthUpUsd).toBeGreaterThan(0);
    expect(raydium.lastUsd).toBeGreaterThan(0);
    expect(typeof raydium.lastTradedAt).toBe("number");
  });

  it("prefers the base mint when both sides are registry mints", () => {
    const pair = tickers.find((t) => t.base === BACKPACK.toUpperCase() && t.target === XSTOCK.toUpperCase())!;
    expect(pair).toMatchObject({ mint: BACKPACK, coinId: "nvidia-backpack-securities", onSolana: true });
  });

  it("uses the target mint when only the target is known", () => {
    const base = raw.find((t) => t.base === BACKPACK.toUpperCase() && t.target === XSTOCK.toUpperCase())!;
    const [t] = normalizeTickers([{ ...base, base: "UNKNOWNMINT1111111111111111111111111111111", coin_id: "lookalike" }], mints);
    expect(t).toMatchObject({ onSolana: true, mint: XSTOCK, coinId: "lookalike" });
  });

  it("does not treat pools of unknown mints as on Solana", () => {
    const none = normalizeTickers(raw, new Map());
    expect(none.every((t) => !t.onSolana && t.mint === null)).toBe(true);
    expect(none.find((t) => t.venueId === "raydium-clmm")?.kind).toBe("dex");
  });

  it("keeps stale and anomalous tickers but flags them", () => {
    const base = raw.find((t) => t.market.identifier === "orca")!;
    const flagged: RwaTicker = { ...base, is_stale: true, is_anomaly: true };
    const [t] = normalizeTickers([flagged], mints);
    expect(t).toMatchObject({ isStale: true, isAnomaly: true, onSolana: true });
  });

  it("keeps missing depth, spread and time as null and skips tickers without a USD price", () => {
    const base = raw[0];
    const sparse: RwaTicker = {
      ...base,
      bid_ask_spread_percentage: null,
      cost_to_move_up_usd: null,
      cost_to_move_down_usd: undefined,
      last_traded_at: null,
    };
    const [t] = normalizeTickers([sparse], mints);
    expect(t).toMatchObject({ spreadPct: null, depthUpUsd: null, depthDownUsd: null, lastTradedAt: null });
    expect(normalizeTickers([{ ...base, converted_last: { usd: null } }], mints)).toEqual([]);
  });

  it("ignores mints that collide case-insensitively", () => {
    const upper = new Map([
      [XSTOCK, "nvidia-xstock"],
      [XSTOCK.toLowerCase(), "other"],
    ]);
    const orca = raw.find((t) => t.market.identifier === "orca" && t.base === XSTOCK.toUpperCase())!;
    expect(normalizeTickers([orca], upper)[0]).toMatchObject({ onSolana: false, mint: null });
  });

  it("detects contract addresses", () => {
    expect(isContractAddress("0X833589FCD6EDB6E08F4C7C32D4F71B54BDA02913")).toBe(true);
    expect(isContractAddress("EPJFWDD5AUFQSSQEM2QN1XZYBAPC8G4WEGGKZWYTDT1V")).toBe(true);
    expect(isContractAddress("USDT")).toBe(false);
    expect(isContractAddress("NVDAB")).toBe(false);
  });
});
