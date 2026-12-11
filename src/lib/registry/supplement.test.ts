import { describe, expect, it, vi } from "vitest";
import type { Asset, TokenListing } from "@/lib/domain/types";
import type { TaggedToken } from "@/lib/sources/jupiter/client";
import type { MintAuthorities } from "@/lib/sources/solana/mint";
import { issuerCreators, issuerFreezeAuthority, planSupplement, sameCompany, type AllowEntry, type Candidate, type RwaRef, type SupplementInput } from "./supplement";
import { supplementRegistry } from "./supplement-run";

const BP = "backpack-securities-ecosystem";
const PS = "prestocks-ecosystem";
const BP_FREEZE = "BpFreeze1111111111111111111111111111111111";
const PS_FREEZE = "PsFreeze1111111111111111111111111111111111";
const BP_DEV = "BpDev111111111111111111111111111111111111111";
const PS_DEV = "PsDev111111111111111111111111111111111111111";
const ATTACKER = "Attacker11111111111111111111111111111111111";
const TOKEN_2022 = "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb";

const token = (mint: string, issuerId: string, issuerName: string, coinId = mint): TokenListing => ({ coinId, symbol: "T", issuerId, issuerName, mint });
const asset = (rwaId: string, name: string, referenceSymbol: string | null, tokens: TokenListing[], ticker = referenceSymbol ?? rwaId): Asset => ({
  rwaId,
  name,
  ticker,
  assetClass: "stock",
  referenceSymbol,
  tokens,
});
const auth = (freezeAuthority: string | null): MintAuthorities => ({ program: TOKEN_2022, mintAuthority: null, freezeAuthority });
const cand = (mint: string, symbol: string, name: string, tag: string, dev: string | null, isVerified = true): Candidate => ({
  mint,
  symbol,
  name,
  tags: ["verified", tag],
  isVerified,
  dev,
});

function baseAssets(): Asset[] {
  return [
    asset("apple", "Apple Inc.", "AAPL", [token("bpApple", BP, "Backpack Securities")]),
    asset("tesla", "Tesla, Inc.", "TSLA", [token("bpTesla", BP, "Backpack Securities")]),
    asset("nvidia", "NVIDIA Corporation", "NVDA", [token("bpNvidia", BP, "Backpack Securities")]),
    asset("microsoft", "Microsoft Corporation", "MSFT", [token("xsMsft", "xstocks-ecosystem", "xStocks")]),
    asset("figure-technology-solutions", "Figure Technology Solutions", "FIGR", [token("xsFigr", "xstocks-ecosystem", "xStocks")]),
    asset("openai-pre-ipo", "OpenAI (Pre-IPO)", null, [token("psOpenai", PS, "PreStocks")], "OPENAI"),
    asset("kalshi-pre-ipo", "Kalshi (Pre-IPO)", null, [token("psKalshi", PS, "PreStocks")], "KALSHI"),
    asset("figure-ai-pre-ipo", "Figure AI (Pre-IPO)", null, [token("psFigure", PS, "PreStocks")], "FIGUREAI"),
  ];
}

const sourced: Candidate[] = [
  cand("bpApple", "AAPL", "Apple - Backpack Securities", "backpack", BP_DEV),
  cand("bpTesla", "TSLA", "Tesla - Backpack Securities", "backpack", BP_DEV),
  cand("bpNvidia", "NVDA", "NVIDIA - Backpack Securities", "backpack", BP_DEV),
  cand("psOpenai", "OPENAI", "OpenAI PreStocks", "prestocks", PS_DEV),
  cand("psKalshi", "KALSHI", "Kalshi PreStocks", "prestocks", PS_DEV),
  cand("psFigure", "FIGUREAI", "Figure AI PreStocks", "prestocks", PS_DEV),
];

function baseAuthorities(extra: Record<string, MintAuthorities> = {}): Map<string, MintAuthorities> {
  return new Map(
    Object.entries({
      bpApple: auth(BP_FREEZE),
      bpTesla: auth(BP_FREEZE),
      bpNvidia: auth(BP_FREEZE),
      psOpenai: auth(PS_FREEZE),
      psKalshi: auth(PS_FREEZE),
      psFigure: auth(PS_FREEZE),
      ...extra,
    }),
  );
}

const rwas: RwaRef[] = [
  { id: "ferrari", symbol: "race", name: "Ferrari", assetType: "stock" },
  { id: "xai-pre-ipo", symbol: "XAI", name: "xAI (Pre-IPO)", assetType: "stock" },
];

function plan(
  candidates: Candidate[],
  options: { authorities?: Record<string, MintAuthorities>; allow?: Record<string, AllowEntry>; profiles?: Record<string, string>; assets?: Asset[] } = {},
) {
  const input: SupplementInput = {
    assets: options.assets ?? baseAssets(),
    candidates: [...sourced, ...candidates],
    authorities: baseAuthorities(options.authorities),
    rwas,
    profileNames: new Map(Object.entries(options.profiles ?? {})),
    allowlist: new Map(Object.entries(options.allow ?? {})),
  };
  return planSupplement(input);
}

const allowAll = (cands: Candidate[], issuerId = BP) => Object.fromEntries(cands.map((c) => [c.mint, { issuerId, symbol: c.symbol.toUpperCase() }]));

describe("issuer provenance", () => {
  it("returns the freeze authority only when every sourced mint shares it", () => {
    expect(issuerFreezeAuthority(baseAssets(), BP, baseAuthorities())).toBe(BP_FREEZE);
    expect(issuerFreezeAuthority(baseAssets(), BP, baseAuthorities({ bpTesla: auth(ATTACKER) }))).toBeNull();
    const partial = baseAuthorities();
    partial.delete("bpNvidia");
    expect(issuerFreezeAuthority(baseAssets(), BP, partial)).toBeNull();
  });

  it("ignores tokens admitted from Jupiter when deriving provenance", () => {
    const assets = baseAssets().filter((a) => a.rwaId !== "nvidia");
    assets.push(asset("nvidia", "NVIDIA Corporation", "NVDA", [token("jupNvda", BP, "Backpack Securities", "jupiter:jupNvda")]));
    expect(issuerFreezeAuthority(assets, BP, baseAuthorities({ jupNvda: auth(BP_FREEZE) }))).toBeNull();
    expect(issuerCreators(assets, BP, [...sourced, cand("jupNvda", "NVDA", "NVIDIA", "backpack", BP_DEV)]).size).toBe(0);
  });

  it("collects creator keys from at least three sourced mints", () => {
    expect([...issuerCreators(baseAssets(), BP, sourced)]).toEqual([BP_DEV]);
    expect(issuerCreators(baseAssets(), BP, sourced.slice(1)).size).toBe(0);
  });
});

describe("planSupplement", () => {
  const msft = cand("bpMsft", "MSFT", "Microsoft - Backpack Securities", "backpack", BP_DEV);

  it("adds an allowlisted, provenance-checked token to the matching company", () => {
    const result = plan([msft], { authorities: { bpMsft: auth(BP_FREEZE) }, allow: allowAll([msft]) });
    expect(result.added).toMatchObject([{ mint: "bpMsft", symbol: "MSFT", rwaId: "microsoft", placement: "existing" }]);
    const tokens = result.assets.find((a) => a.rwaId === "microsoft")!.tokens;
    expect(tokens.map((t) => [t.mint, t.issuerId, t.coinId])).toContainEqual(["bpMsft", BP, "jupiter:bpMsft"]);
  });

  it("only proposes a token that passes every check but is not on the reviewed allowlist", () => {
    const result = plan([msft], { authorities: { bpMsft: auth(BP_FREEZE) } });
    expect(result.added).toEqual([]);
    expect(result.proposed).toMatchObject([{ mint: "bpMsft", rwaId: "microsoft", issuerId: BP }]);
    expect(result.assets.find((a) => a.rwaId === "microsoft")!.tokens).toHaveLength(1);
  });

  it("rejects a lookalike that copies the issuer's freeze authority but was created by another key", () => {
    const fake = cand("fakeMsft", "MSFT", "Microsoft - Backpack Securities", "backpack", ATTACKER);
    const result = plan([fake], { authorities: { fakeMsft: auth(BP_FREEZE) }, allow: allowAll([fake]) });
    expect(result.added).toEqual([]);
    expect(result.rejected[0]).toMatchObject({ mint: "fakeMsft", reason: "not created by a key that created the issuer's verified mints" });
  });

  it("rejects a token whose freeze authority differs even when the creator matches", () => {
    const odd = cand("oddMsft", "MSFT", "Microsoft - Backpack Securities", "backpack", BP_DEV);
    const result = plan([odd], { authorities: { oddMsft: auth(ATTACKER) }, allow: allowAll([odd]) });
    expect(result.rejected[0].reason).toBe("freeze authority differs from the issuer's verified mints");
  });

  it("rejects unverified tokens, unknown creators and allowlist mismatches", () => {
    const unverified = cand("bpA", "MSFT", "Microsoft - Backpack Securities", "backpack", BP_DEV, false);
    const noDev = cand("bpB", "RACE", "Ferrari - Backpack Securities", "backpack", null);
    const mismatch = cand("bpC", "RACE", "Ferrari - Backpack Securities", "backpack", BP_DEV);
    const result = plan([unverified, noDev, mismatch], {
      authorities: { bpA: auth(BP_FREEZE), bpB: auth(BP_FREEZE), bpC: auth(BP_FREEZE) },
      allow: { bpC: { issuerId: BP, symbol: "MSFT" } },
    });
    expect(result.added).toEqual([]);
    expect(result.rejected.map((r) => r.reason)).toEqual([
      "not verified on Jupiter",
      "not created by a key that created the issuer's verified mints",
      "does not match its reviewed allowlist entry",
    ]);
  });

  it("never attaches a token to a different company that shares its symbol", () => {
    const figr = cand("bpFigr", "FIGR", "Figure AI - Backpack Securities", "backpack", BP_DEV);
    const result = plan([figr], { authorities: { bpFigr: auth(BP_FREEZE) }, allow: allowAll([figr]) });
    expect(result.added).toEqual([]);
    expect(result.rejected[0].reason).toBe("FIGR belongs to Figure Technology Solutions");
  });

  it("creates a company from a CoinGecko RWA when the registry has none", () => {
    const race = cand("bpRace", "RACE", "Ferrari - Backpack Securities", "backpack", BP_DEV);
    const result = plan([race], { authorities: { bpRace: auth(BP_FREEZE) }, allow: allowAll([race]) });
    expect(result.added).toMatchObject([{ rwaId: "ferrari", placement: "rwa" }]);
    expect(result.assets.find((a) => a.rwaId === "ferrari")).toMatchObject({ name: "Ferrari", referenceSymbol: "RACE", assetClass: "stock" });
  });

  it("asks for a Finnhub profile before inventing a listed company, and only accepts a matching name", () => {
    const opnw = cand("bpOpnw", "OPNW", "OpenWorld - Backpack Securities", "backpack", BP_DEV);
    const options = { authorities: { bpOpnw: auth(BP_FREEZE) }, allow: allowAll([opnw]) };
    expect(plan([opnw], options).needsProfile).toEqual(["OPNW"]);
    expect(plan([opnw], { ...options, profiles: { OPNW: "" } }).rejected[0].reason).toBe("no Finnhub profile for OPNW");
    expect(plan([opnw], { ...options, profiles: { OPNW: "Opendoor Works" } }).rejected[0].reason).toBe("Finnhub lists OPNW as Opendoor Works");
    const ok = plan([opnw], { ...options, profiles: { OPNW: "OpenWorld Inc" } });
    expect(ok.assets.find((a) => a.rwaId === "jup-openworld")).toMatchObject({ referenceSymbol: "OPNW", ticker: "OPNW" });
  });

  it("places pre-IPO tokens without a reference price and only on exact name matches", () => {
    const xai = cand("psXai", "XAI", "xAI PreStocks", "prestocks", PS_DEV);
    const zip = cand("psZip", "ZIPLINE", "Zipline PreStocks", "prestocks", PS_DEV);
    const ai = cand("psAi", "AI", "AI PreStocks", "prestocks", PS_DEV);
    const all = [xai, zip, ai];
    const result = plan(all, {
      authorities: { psXai: auth(PS_FREEZE), psZip: auth(PS_FREEZE), psAi: auth(PS_FREEZE) },
      allow: allowAll(all, PS),
    });
    expect(result.added.map((a) => [a.symbol, a.rwaId, a.placement])).toEqual([
      ["AI", "jup-ai-pre-ipo", "new"],
      ["XAI", "xai-pre-ipo", "rwa"],
      ["ZIPLINE", "jup-zipline-pre-ipo", "new"],
    ]);
    for (const id of ["xai-pre-ipo", "jup-zipline-pre-ipo", "jup-ai-pre-ipo"]) expect(result.assets.find((a) => a.rwaId === id)?.referenceSymbol).toBeNull();
    expect(result.assets.find((a) => a.rwaId === "figure-ai-pre-ipo")!.tokens).toHaveLength(1);
  });

  it("refuses a second token from the same issuer for one company", () => {
    const apple2 = cand("bpApple2", "AAPL", "Apple - Backpack Securities", "backpack", BP_DEV);
    const result = plan([apple2], { authorities: { bpApple2: auth(BP_FREEZE) }, allow: allowAll([apple2]) });
    expect(result.rejected[0].reason).toBe("apple already has a Backpack Securities token");
  });

  it("does nothing for an issuer whose provenance is not established", () => {
    const result = plan([msft], { authorities: { bpMsft: auth(BP_FREEZE), bpTesla: auth(ATTACKER) }, allow: allowAll([msft]) });
    expect(result.rejected[0].reason).toBe("issuer provenance is not established");
  });

  it("does not modify the input assets", () => {
    const assets = baseAssets();
    plan([msft], { assets, authorities: { bpMsft: auth(BP_FREEZE) }, allow: allowAll([msft]) });
    expect(assets.find((a) => a.rwaId === "microsoft")!.tokens).toHaveLength(1);
  });
});

describe("sameCompany", () => {
  it("needs every word of the shorter name, and an exact first word for one-word names", () => {
    expect(sameCompany("Figure AI", "Figure Technology Solutions")).toBe(false);
    expect(sameCompany("Block", "Block, Inc.")).toBe(true);
    expect(sameCompany("Block", "Energy Block Holdings")).toBe(false);
    expect(sameCompany("Berkshire Hathaway Inc. Class B", "Berkshire Hathaway")).toBe(true);
    expect(sameCompany("OpenWorld", "Open World Inc")).toBe(true);
    expect(sameCompany("xAI", "xAI (Pre-IPO)")).toBe(true);
    expect(sameCompany("Nokia Oyj", "Nokia")).toBe(true);
    expect(sameCompany("", "Nokia")).toBe(false);
  });
});

describe("supplementRegistry", () => {
  const tagged = (c: Candidate): TaggedToken => ({ ...c, liquidityUsd: null });

  it("looks up Finnhub profiles in a second pass and treats lookup failures as no profile", async () => {
    const opnw = cand("bpOpnw", "OPNW", "OpenWorld - Backpack Securities", "backpack", BP_DEV);
    const pusa = cand("bpPusa", "PUSA", "Powerus - Backpack Securities", "backpack", BP_DEV);
    const getProfile = vi.fn(async (symbol: string) => {
      if (symbol === "PUSA") throw new Error("rate limited");
      return { name: "OpenWorld Inc", ticker: symbol, exchange: "NASDAQ" };
    });
    const result = await supplementRegistry(baseAssets(), {
      jupiter: { listTaggedTokens: async () => [...sourced, opnw, pusa].map(tagged) },
      coingecko: { listRwas: async () => [] },
      finnhub: { getProfile },
      readAuthorities: async () => baseAuthorities({ bpOpnw: auth(BP_FREEZE), bpPusa: auth(BP_FREEZE) }),
      allowlist: new Map(Object.entries(allowAll([opnw, pusa]))),
    });
    expect(getProfile).toHaveBeenCalledTimes(2);
    expect(result.added.map((a) => a.rwaId)).toEqual(["jup-openworld"]);
    expect(result.rejected).toContainEqual({ mint: "bpPusa", symbol: "PUSA", reason: "no Finnhub profile for PUSA" });
  });
});
