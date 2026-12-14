import { describe, expect, it, vi } from "vitest";
import type { Asset, TokenListing } from "@/lib/domain/types";
import type { TaggedToken } from "@/lib/sources/jupiter/client";
import type { MintAuthorities } from "@/lib/sources/solana/mint";
import { base58Decode, base58Encode } from "@/lib/sources/solana/base58";
import type { Creation } from "@/lib/sources/helius/creation";
import {
  SUPPLEMENT_ISSUERS,
  confirmedCreators,
  creatorSample,
  issuerCreators,
  issuerFreezeAuthorities,
  issuerMintProgram,
  planSupplement,
  sameCompany,
  type AllowEntry,
  type Candidate,
  type ProgramAccount,
  type RwaRef,
  type SupplementInput,
} from "./supplement";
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
  options: {
    authorities?: Record<string, MintAuthorities>;
    accounts?: Map<string, ProgramAccount>;
    allow?: Record<string, AllowEntry>;
    profiles?: Record<string, string>;
    assets?: Asset[];
    sourcedCandidates?: Candidate[];
  } = {},
) {
  const input: SupplementInput = {
    assets: options.assets ?? baseAssets(),
    candidates: [...(options.sourcedCandidates ?? sourced), ...candidates],
    authorities: baseAuthorities(options.authorities),
    authorityAccounts: options.accounts ?? new Map(),
    rwas,
    profileNames: new Map(Object.entries(options.profiles ?? {})),
    allowlist: new Map(Object.entries(options.allow ?? {})),
  };
  return planSupplement(input);
}

const allowAll = (cands: Candidate[], issuerId = BP) => Object.fromEntries(cands.map((c) => [c.mint, { issuerId, symbol: c.symbol.toUpperCase() }]));

describe("issuer provenance", () => {
  it("returns only freeze authorities shared by at least three sourced mints, and none if any sourced mint is unreadable", () => {
    expect([...issuerFreezeAuthorities(baseAssets(), BP, baseAuthorities())]).toEqual([BP_FREEZE]);
    expect(issuerFreezeAuthorities(baseAssets(), BP, baseAuthorities({ bpTesla: auth(ATTACKER) })).size).toBe(0);
    const partial = baseAuthorities();
    partial.delete("bpNvidia");
    expect(issuerFreezeAuthorities(baseAssets(), BP, partial).size).toBe(0);
  });

  it("keeps every freeze authority an issuer uses on at least three sourced mints", () => {
    const mints = ["o1", "o2", "o3", "o4", "o5", "o6", "o7"];
    const assets = mints.map((mint) => asset(mint, mint, mint.toUpperCase(), [token(mint, "ondo-tokenized-assets", "Ondo Finance")]));
    const freezes = { o1: "F1", o2: "F1", o3: "F1", o4: "F2", o5: "F2", o6: "F2", o7: "F3" };
    const authorities = new Map(Object.entries(freezes).map(([mint, freeze]) => [mint, auth(freeze)]));
    expect([...issuerFreezeAuthorities(assets, "ondo-tokenized-assets", authorities)].sort()).toEqual(["F1", "F2"]);
  });

  it("ignores tokens admitted from Jupiter when deriving provenance", () => {
    const assets = baseAssets().filter((a) => a.rwaId !== "nvidia");
    assets.push(asset("nvidia", "NVIDIA Corporation", "NVDA", [token("jupNvda", BP, "Backpack Securities", "jupiter:jupNvda")]));
    expect(issuerFreezeAuthorities(assets, BP, baseAuthorities({ jupNvda: auth(BP_FREEZE) })).size).toBe(0);
    expect(issuerCreators(assets, BP, [...sourced, cand("jupNvda", "NVDA", "NVIDIA", "backpack", BP_DEV)]).size).toBe(0);
  });

  it("collects creator keys from at least three sourced mints", () => {
    expect([...issuerCreators(baseAssets(), BP, sourced)]).toEqual([BP_DEV]);
    expect(issuerCreators(baseAssets(), BP, sourced.slice(1)).size).toBe(0);
  });

  it("does not trust a creator key that made fewer than three sourced mints", () => {
    const assets = [...baseAssets(), asset("amd", "Advanced Micro Devices", "AMD", [token("bpAmd", BP, "Backpack Securities")])];
    const minority = [...sourced, cand("bpAmd", "AMD", "AMD - Backpack Securities", "backpack", ATTACKER)];
    expect([...issuerCreators(assets, BP, minority)]).toEqual([BP_DEV]);
    const byMinority = cand("bpMsft", "MSFT", "Microsoft - Backpack Securities", "backpack", ATTACKER);
    const result = plan([byMinority], {
      assets,
      sourcedCandidates: minority,
      authorities: { bpAmd: auth(BP_FREEZE), bpMsft: auth(BP_FREEZE) },
      allow: allowAll([byMinority]),
    });
    expect(result.added).toEqual([]);
    expect(result.proposed).toEqual([]);
    expect(result.rejected).toContainEqual({ mint: "bpMsft", symbol: "MSFT", reason: "not created by a key that created the issuer's verified mints" });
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

  it("only proposes a token whose creator key and freeze authority match but that is not on the reviewed allowlist", () => {
    const result = plan([msft], { authorities: { bpMsft: auth(BP_FREEZE) } });
    expect(result.added).toEqual([]);
    expect(result.proposed).toMatchObject([{ mint: "bpMsft", rwaId: "microsoft", issuerId: BP }]);
    expect(result.assets.find((a) => a.rwaId === "microsoft")!.tokens).toHaveLength(1);
  });

  it("rejects unattested tokens that Jupiter has not verified or that have no creator key, even when allowlisted", () => {
    const unverified = cand("bpA", "MSFT", "Microsoft - Backpack Securities", "backpack", BP_DEV, false);
    const noDev = cand("bpB", "RACE", "Ferrari - Backpack Securities", "backpack", null);
    const result = plan([unverified, noDev], {
      authorities: { bpA: auth(BP_FREEZE), bpB: auth(BP_FREEZE) },
      allow: allowAll([unverified, noDev]),
    });
    expect(result.added).toEqual([]);
    expect(result.proposed).toEqual([]);
    expect(result.rejected.map((r) => r.reason)).toEqual(["not verified on Jupiter", "not created by a key that created the issuer's verified mints"]);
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

  it("rejects name-only matches, foreign creators and allowlist mismatches", () => {
    const nameOnly = cand("bpA", "MSFT", "Microsoft - Backpack Securities", "backpack", BP_DEV);
    const foreign = cand("bpB", "RACE", "Ferrari - Backpack Securities", "backpack", ATTACKER);
    const mismatch = cand("bpC", "RACE", "Ferrari - Backpack Securities", "backpack", BP_DEV);
    const result = plan([nameOnly, foreign, mismatch], {
      authorities: { bpB: auth(BP_FREEZE), bpC: auth(BP_FREEZE) },
      allow: { bpA: { issuerId: BP, symbol: "MSFT" }, bpC: { issuerId: BP, symbol: "MSFT" } },
    });
    expect(result.added).toEqual([]);
    expect(result.proposed).toEqual([]);
    expect(result.rejected.map((r) => r.reason)).toEqual([
      "freeze authority differs from the issuer's verified mints",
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

  it("creates a company from a Coingecko RWA when the registry has none", () => {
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

describe("issuer program attestation", () => {
  const key = (n: number) => base58Encode(new Uint8Array(32).fill(n));
  const PROGRAM = "FewRXXTzV2WwigvTQNsVanhEmCM9wzfNvoT1divNtbVH";
  const OTHER_PROGRAM = key(51);
  const DISCRIMINATOR = Uint8Array.from(Buffer.from("8fad24ffc0b9dc3e", "hex"));
  const record = (mint: string, owner = PROGRAM, discriminator = DISCRIMINATOR): ProgramAccount => {
    const data = new Uint8Array(80);
    data.set(discriminator, 0);
    data.set(new Uint8Array(32).fill(60), 8);
    data.set(base58Decode(mint), 40);
    return { owner, data };
  };
  const withAuthority = (mintAuthority: string | null, freezeAuthority: string | null = BP_FREEZE): MintAuthorities => ({
    program: TOKEN_2022,
    mintAuthority,
    freezeAuthority,
  });
  const [APPLE, TESLA, NVIDIA, AXP, SPOOF, FOREIGN] = [1, 2, 3, 4, 5, 6].map(key);
  const assets = () => [
    asset("apple", "Apple Inc.", "AAPL", [token(APPLE, BP, "Backpack Securities")]),
    asset("tesla", "Tesla, Inc.", "TSLA", [token(TESLA, BP, "Backpack Securities")]),
    asset("nvidia", "NVIDIA Corporation", "NVDA", [token(NVIDIA, BP, "Backpack Securities")]),
    asset("american-express", "American Express", "AXP", [token("xsAxp", "xstocks-ecosystem", "xStocks")]),
  ];
  const authorities = (extra: Record<string, MintAuthorities> = {}) => ({
    [APPLE]: withAuthority(key(11)),
    [TESLA]: withAuthority(key(12)),
    [NVIDIA]: withAuthority(key(13)),
    ...extra,
  });
  const accounts = (extra: Array<[string, ProgramAccount]> = []) =>
    new Map<string, ProgramAccount>([[key(11), record(APPLE)], [key(12), record(TESLA)], [key(13), record(NVIDIA)], ...extra]);
  const listed = (mint: string) => cand(mint, "AXP", "American Express Company", "backpack", null, false);
  const run = (candidate: Candidate, extraAuthorities: Record<string, MintAuthorities>, extraAccounts: Array<[string, ProgramAccount]> = []) =>
    plan([candidate], { assets: assets(), sourcedCandidates: [], authorities: authorities(extraAuthorities), accounts: accounts(extraAccounts) });

  it("learns the issuance program and where its accounts record the mint", () => {
    expect(issuerMintProgram(assets(), BP, new Map(Object.entries(authorities())), accounts())).toEqual({
      owner: PROGRAM,
      discriminator: "8fad24ffc0b9dc3e",
      offset: 40,
    });
  });

  it("learns nothing when sourced mints share one mint authority or disagree on the layout", () => {
    const shared = new Map(Object.entries(authorities({ [TESLA]: withAuthority(key(11)), [NVIDIA]: withAuthority(key(11)) })));
    expect(issuerMintProgram(assets(), BP, shared, accounts())).toBeNull();
    const moved = record(NVIDIA);
    moved.data = Uint8Array.from([...moved.data.subarray(0, 8), ...new Uint8Array(4), ...moved.data.subarray(8, 76)]);
    expect(issuerMintProgram(assets(), BP, new Map(Object.entries(authorities())), accounts([[key(13), moved]]))).toBeNull();
    expect(issuerMintProgram(assets(), BP, new Map(Object.entries(authorities())), accounts([[key(13), record(NVIDIA, OTHER_PROGRAM)]]))).toBeNull();
  });

  it("learns nothing when a sourced mint authority is a wallet or a token program account", () => {
    for (const owner of ["11111111111111111111111111111111", TOKEN_2022, "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA"]) {
      const allOwned = new Map<string, ProgramAccount>([[key(11), record(APPLE, owner)], [key(12), record(TESLA, owner)], [key(13), record(NVIDIA, owner)]]);
      expect(issuerMintProgram(assets(), BP, new Map(Object.entries(authorities())), allOwned)).toBeNull();
    }
  });

  it("fails closed with a warning when the learned record differs from the pinned one", () => {
    const other = new Map<string, ProgramAccount>([
      [key(11), record(APPLE, OTHER_PROGRAM)],
      [key(12), record(TESLA, OTHER_PROGRAM)],
      [key(13), record(NVIDIA, OTHER_PROGRAM)],
      [key(14), record(AXP, OTHER_PROGRAM)],
    ]);
    const result = plan([listed(AXP)], { assets: assets(), sourcedCandidates: [], authorities: authorities({ [AXP]: withAuthority(key(14)) }), accounts: other });
    expect(issuerMintProgram(assets(), BP, new Map(Object.entries(authorities())), other)?.owner).toBe(OTHER_PROGRAM);
    expect(result.added).toEqual([]);
    expect(result.rejected).toContainEqual({ mint: AXP, symbol: "AXP", reason: "issuer provenance is not established" });
    expect(result.warnings).toEqual(["Backpack Securities: sourced mints do not match the reviewed mint program record, so no mint is attested"]);
  });

  it("does not attest a mint whose record has the right owner but a different account type", () => {
    const wrongType = record(AXP, PROGRAM, new Uint8Array(8).fill(1));
    const result = run(listed(AXP), { [AXP]: withAuthority(key(14)) }, [[key(14), wrongType]]);
    expect(result.added).toEqual([]);
    expect(result.rejected).toContainEqual({ mint: AXP, symbol: "AXP", reason: "not verified on Jupiter" });
  });

  it("rejects a record too short to hold the mint", () => {
    const short = { owner: PROGRAM, data: record(AXP).data.subarray(0, 60) };
    const result = run(listed(AXP), { [AXP]: withAuthority(key(14)) }, [[key(14), short]]);
    expect(result.added).toEqual([]);
    expect(result.rejected).toContainEqual({ mint: AXP, symbol: "AXP", reason: "mint authority record is malformed" });
  });

  it("accepts an unverified, untagged-by-Jupiter mint whose issuer program records it", () => {
    const result = run(listed(AXP), { [AXP]: withAuthority(key(14)) }, [[key(14), record(AXP)]]);
    expect(result.added).toMatchObject([{ mint: AXP, symbol: "AXP", rwaId: "american-express", placement: "existing", issuerId: BP }]);
  });

  it("trusts the program record over a Jupiter creator key it has not seen", () => {
    const operational = cand(AXP, "AXP", "American Express - Backpack Securities", "backpack", ATTACKER);
    const sourcedDevs = [APPLE, TESLA, NVIDIA].map((mint) => cand(mint, "T", "T", "backpack", BP_DEV));
    const result = plan([operational], {
      assets: assets(),
      sourcedCandidates: sourcedDevs,
      authorities: authorities({ [AXP]: withAuthority(key(14)) }),
      accounts: accounts([[key(14), record(AXP)]]),
    });
    expect(result.added).toMatchObject([{ mint: AXP, rwaId: "american-express" }]);
    const unrecorded = plan([operational], { assets: assets(), sourcedCandidates: sourcedDevs, authorities: authorities({ [AXP]: withAuthority(key(14)) }) });
    expect(unrecorded.rejected).toContainEqual({ mint: AXP, symbol: "AXP", reason: "not created by a key that created the issuer's verified mints" });
  });

  it("rejects a lookalike that points its mint authority at another mint's issuer account", () => {
    const result = run(listed(SPOOF), { [SPOOF]: withAuthority(key(11)) });
    expect(result.added).toEqual([]);
    expect(result.rejected).toContainEqual({ mint: SPOOF, symbol: "AXP", reason: "mint authority records a different mint" });
  });

  it("rejects a lookalike with a different freeze authority even if a program records it", () => {
    const result = run(listed(FOREIGN), { [FOREIGN]: withAuthority(key(16), ATTACKER) }, [[key(16), record(FOREIGN)]]);
    expect(result.added).toEqual([]);
    expect(result.rejected).toContainEqual({ mint: FOREIGN, symbol: "AXP", reason: "freeze authority differs from the issuer's verified mints" });
  });

  it("rejects an unverified mint recorded by a different program", () => {
    const result = run(listed(FOREIGN), { [FOREIGN]: withAuthority(key(16)) }, [[key(16), record(FOREIGN, OTHER_PROGRAM)]]);
    expect(result.added).toEqual([]);
    expect(result.proposed).toEqual([]);
    expect(result.rejected).toContainEqual({ mint: FOREIGN, symbol: "AXP", reason: "not verified on Jupiter" });
  });
});

describe("xStocks and Ondo tickers", () => {
  const XS = "xstocks-ecosystem";
  const XS_FREEZE = "XsFreeze1111111111111111111111111111111111";
  const XS_DEV = "XsDev111111111111111111111111111111111111111";
  const assets = () => [
    asset("apple", "Apple Inc.", "AAPL", [token("xsApple", XS, "xStocks")]),
    asset("tesla", "Tesla, Inc.", "TSLA", [token("xsTesla", XS, "xStocks")]),
    asset("nvidia", "NVIDIA Corporation", "NVDA", [token("xsNvidia", XS, "xStocks")]),
    asset("american-express", "American Express", "AXP", [token("bpAxp", BP, "Backpack Securities")]),
  ];
  const sourcedXs = ["xsApple", "xsTesla", "xsNvidia"].map((mint) => cand(mint, "T", "T xStock", "xstocks", XS_DEV));

  const freeze = Object.fromEntries(["xsApple", "xsTesla", "xsNvidia", "xsAxp"].map((mint) => [mint, auth(XS_FREEZE)]));

  it("strips the issuer suffix from the symbol and name before placing the token", () => {
    const axp = cand("xsAxp", "AXPx", "American Express xStock", "xstocks", XS_DEV);
    const result = plan([axp], { assets: assets(), sourcedCandidates: sourcedXs, authorities: freeze, allow: allowAll([axp], XS) });
    expect(result.added).toMatchObject([{ mint: "xsAxp", symbol: "AXPX", rwaId: "american-express", issuerId: XS }]);
    expect(result.assets.find((a) => a.rwaId === "american-express")!.tokens.map((t) => t.issuerName)).toEqual(["Backpack Securities", "xStocks"]);
  });

  it("only proposes a creator-matched xStock until it is reviewed", () => {
    const axp = cand("xsAxp", "AXPx", "American Express xStock", "xstocks", XS_DEV);
    const result = plan([axp], { assets: assets(), sourcedCandidates: sourcedXs, authorities: freeze });
    expect(result.added).toEqual([]);
    expect(result.proposed).toMatchObject([{ mint: "xsAxp", rwaId: "american-express" }]);
  });

  it("rejects a symbol without the issuer suffix instead of stripping a real letter", () => {
    const bare = cand("xsAxp", "AXP", "American Express xStock", "xstocks", XS_DEV);
    const result = plan([bare], { assets: assets(), sourcedCandidates: sourcedXs, authorities: freeze, allow: allowAll([bare], XS) });
    expect(result.added).toEqual([]);
    expect(result.rejected).toContainEqual({ mint: "xsAxp", symbol: "AXP", reason: "symbol lacks the xStocks suffix" });
  });

  it("maps Ondo symbols only when they end in ON", () => {
    const OD = "ondo-tokenized-assets";
    const ondoAssets = [
      asset("apple", "Apple Inc.", "AAPL", [token("odApple", OD, "Ondo Finance")]),
      asset("tesla", "Tesla, Inc.", "TSLA", [token("odTesla", OD, "Ondo Finance")]),
      asset("nvidia", "NVIDIA Corporation", "NVDA", [token("odNvidia", OD, "Ondo Finance")]),
      asset("american-express", "American Express", "AXP", []),
      asset("caterpillar", "Caterpillar Inc.", "CAT", []),
    ];
    const sourcedOd = ["odApple", "odTesla", "odNvidia"].map((mint) => cand(mint, "T", "T", "ondo", XS_DEV));
    const axp = cand("odAxp", "AXPon", "American Express (Ondo Tokenized)", "ondo", XS_DEV);
    const cat = cand("odCat", "CAT", "Caterpillar (Ondo Tokenized)", "ondo", XS_DEV);
    const authorities = Object.fromEntries(["odApple", "odTesla", "odNvidia", "odAxp", "odCat"].map((mint) => [mint, auth(XS_FREEZE)]));
    const result = plan([axp, cat], { assets: ondoAssets, sourcedCandidates: sourcedOd, authorities, allow: allowAll([axp, cat], OD) });
    expect(result.added).toMatchObject([{ mint: "odAxp", symbol: "AXPON", rwaId: "american-express", issuerId: OD }]);
    expect(result.rejected).toContainEqual({ mint: "odCat", symbol: "CAT", reason: "symbol lacks the Ondo Finance suffix" });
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
      return { name: "OpenWorld Inc", ticker: symbol, exchange: "NASDAQ", logo: null };
    });
    const result = await supplementRegistry(baseAssets(), {
      jupiter: { listTaggedTokens: async () => [...sourced, opnw, pusa].map(tagged) },
      coingecko: { listRwas: async () => [] },
      finnhub: { getProfile },
      readAuthorities: async () => baseAuthorities({ bpOpnw: auth(BP_FREEZE), bpPusa: auth(BP_FREEZE) }),
      readAccounts: async () => new Map(),
      issuerLists: [],
      allowlist: new Map(Object.entries(allowAll([opnw, pusa]))),
    });
    expect(getProfile).toHaveBeenCalledTimes(2);
    expect(result.added.map((a) => a.rwaId)).toEqual(["jup-openworld"]);
    expect(result.rejected).toContainEqual({ mint: "bpPusa", symbol: "PUSA", reason: "no Finnhub profile for PUSA" });
  });

  it("merges issuer-listed mints Jupiter does not know, deduplicated against Jupiter, and reads their mint authority accounts", async () => {
    const listedTwice = cand("bpApple", "AAPL", "Apple Inc.", "backpack", null, false);
    const ferrari = cand("bpRace", "RACE", "Ferrari N.V.", "backpack", null, false);
    const readAccounts = vi.fn(async () => new Map<string, ProgramAccount>());
    const result = await supplementRegistry(baseAssets(), {
      jupiter: { listTaggedTokens: async () => sourced.map(tagged) },
      coingecko: { listRwas: async () => [] },
      finnhub: { getProfile: vi.fn(async () => null) },
      readAuthorities: async () => baseAuthorities({ bpRace: { program: TOKEN_2022, mintAuthority: "RaceAuth", freezeAuthority: BP_FREEZE } }),
      readAccounts,
      issuerLists: [async () => [listedTwice, ferrari]],
      allowlist: new Map(),
    });
    expect(readAccounts).toHaveBeenCalledWith(["RaceAuth"]);
    expect(result.proposed).toEqual([]);
    expect(result.rejected).toEqual([{ mint: "bpRace", symbol: "RACE", reason: "not verified on Jupiter" }]);
  });
});

describe("creator attestation", () => {
  const XS = "xstocks-ecosystem";
  const XS_FREEZE = "XsFreeze1111111111111111111111111111111111";
  const XS_DEV = SUPPLEMENT_ISSUERS.find((issuer) => issuer.issuerId === XS)!.creatorKeys[0];
  const SOURCED = ["xsApple", "xsTesla", "xsNvidia"];
  const assets = (extra: TokenListing[] = []) => [
    asset("apple", "Apple Inc.", "AAPL", [token("xsApple", XS, "xStocks")]),
    asset("tesla", "Tesla, Inc.", "TSLA", [token("xsTesla", XS, "xStocks")]),
    asset("nvidia", "NVIDIA Corporation", "NVDA", [token("xsNvidia", XS, "xStocks")]),
    asset("american-express", "American Express", "AXP", []),
    asset("caterpillar", "Caterpillar Inc.", "CAT", extra),
  ];
  const sourcedXs = SOURCED.map((mint) => cand(mint, "T", "T xStock", "xstocks", XS_DEV));
  const freeze = Object.fromEntries([...SOURCED, "xsAxp", "xsCat"].map((mint) => [mint, auth(XS_FREEZE)]));
  const axp = cand("xsAxp", "AXPx", "American Express xStock", "xstocks", XS_DEV);
  const signed = (...signers: string[]): Creation => ({ ok: true, signature: "sig", signers });
  const creations = (extra: Record<string, Creation> = {}, sourcedSigner = XS_DEV) =>
    new Map<string, Creation>([...SOURCED.map((mint): [string, Creation] => [mint, signed(sourcedSigner, mint)]), ...Object.entries(extra)]);
  const run = (map: Map<string, Creation> | undefined, options: { allow?: Record<string, AllowEntry>; extra?: TokenListing[]; authorities?: Record<string, MintAuthorities> } = {}) =>
    planSupplement({
      assets: assets(options.extra),
      candidates: [...sourcedXs, axp],
      authorities: baseAuthorities({ ...freeze, ...options.authorities }),
      authorityAccounts: new Map(),
      rwas: [],
      profileNames: new Map(),
      allowlist: new Map(Object.entries(options.allow ?? {})),
      creations: map,
    });

  it("confirms a creator key only when it signed the creation of three sourced mints", () => {
    expect([...confirmedCreators(assets(), XS, creations())]).toEqual([XS_DEV]);
    const two = creations({ xsNvidia: signed(ATTACKER, "xsNvidia") });
    expect(confirmedCreators(assets(), XS, two).size).toBe(0);
    const failed = creations({ xsNvidia: { ok: false, reason: "creation transaction not found" } });
    expect(confirmedCreators(assets(), XS, failed).size).toBe(0);
    const needs = new Set<string>();
    expect(confirmedCreators(assets(), XS, new Map(), needs).size).toBe(0);
    expect([...needs].sort()).toEqual([...SOURCED].sort());
  });

  it("samples sourced mints evenly, ignores Jupiter-admitted ones and needs at least three", () => {
    const many = Array.from({ length: 20 }, (_, i) => asset(`a${i}`, `A${i}`, `A${i}`, [token(`m${String(i).padStart(2, "0")}`, XS, "xStocks")]));
    expect(creatorSample(many, XS)).toEqual(["m00", "m02", "m05", "m07", "m10", "m12", "m15", "m17"]);
    const jupiter = assets().map((a) => ({ ...a, tokens: a.tokens.map((t) => ({ ...t, coinId: `jupiter:${t.mint}` })) }));
    expect(creatorSample(jupiter, XS)).toEqual([]);
    expect(creatorSample(assets().slice(0, 2), XS)).toEqual([]);
  });

  it("admits a mint whose creation a confirmed creator key signed, without the allowlist", () => {
    const result = run(creations({ xsAxp: signed(XS_DEV, "xsAxp") }));
    expect(result.proposed).toEqual([]);
    expect(result.added).toMatchObject([{ mint: "xsAxp", symbol: "AXPX", rwaId: "american-express" }]);
    expect(result.admitted).toEqual([{ mint: "xsAxp", symbol: "AXPX", issuerId: XS, proof: "creator" }]);
    expect(result.needsCreation).toEqual([]);
  });

  it("falls back to proposing when another key signed the creation", () => {
    const result = run(creations({ xsAxp: signed(ATTACKER, "xsAxp") }));
    expect(result.added).toEqual([]);
    expect(result.proposed).toMatchObject([{ mint: "xsAxp" }]);
    expect(result.unproven).toContainEqual({ mint: "xsAxp", symbol: "AXPX", issuerId: XS, reason: "creation not signed by a confirmed creator key" });
  });

  it("passes a failed creation lookup through as the reason and never admits", () => {
    for (const reason of ["earliest transaction does not initialize a mint", "earliest transaction initializes a different mint", "creation transaction not found within bounds"]) {
      const result = run(creations({ xsAxp: { ok: false, reason } }));
      expect(result.added).toEqual([]);
      expect(result.unproven).toContainEqual({ mint: "xsAxp", symbol: "AXPX", issuerId: XS, reason });
    }
  });

  it("does not trust a creator key that is not confirmed onchain", () => {
    const scattered = new Map<string, Creation>([
      ["xsApple", signed("K1", "xsApple")],
      ["xsTesla", signed("K2", "xsTesla")],
      ["xsNvidia", signed("K3", "xsNvidia")],
      ["xsAxp", signed(XS_DEV, "xsAxp")],
    ]);
    const result = run(scattered);
    expect(result.added).toEqual([]);
    expect(result.unproven).toContainEqual({ mint: "xsAxp", symbol: "AXPX", issuerId: XS, reason: "no creator key is confirmed onchain" });
  });

  it("still rejects a creator-signed mint whose freeze authority differs", () => {
    const result = run(creations({ xsAxp: signed(XS_DEV, "xsAxp") }), { authorities: { xsAxp: auth(ATTACKER) } });
    expect(result.added).toEqual([]);
    expect(result.rejected).toContainEqual({ mint: "xsAxp", symbol: "AXPX", reason: "freeze authority differs from the issuer's verified mints" });
  });

  it("asks for the creations it needs and admits nothing until they are read", () => {
    const result = run(new Map());
    expect(result.added).toEqual([]);
    expect(result.needsCreation).toEqual([...SOURCED, "xsAxp"].sort());
  });

  it("labels tokens already admitted from the allowlist with the proof they now have", () => {
    const existing = token("xsCat", XS, "xStocks", "jupiter:xsCat");
    const result = run(creations({ xsAxp: signed(ATTACKER, "xsAxp"), xsCat: signed(XS_DEV, "xsCat") }), { extra: [existing] });
    expect(result.admitted).toEqual([{ mint: "xsCat", symbol: "T", issuerId: XS, proof: "creator" }]);
    const unproven = run(creations({ xsCat: { ok: false, reason: "creation transaction not found" } }), { extra: [existing] });
    expect(unproven.admitted).toEqual([{ mint: "xsCat", symbol: "T", issuerId: XS, proof: "allowlist" }]);
    expect(unproven.assets.flatMap((a) => a.tokens).map((t) => t.mint)).toContain("xsCat");
  });

  it("behaves exactly as before when creations are not available", () => {
    const allow = allowAll([axp], XS);
    const without = run(undefined, { allow });
    expect(without.added).toMatchObject([{ mint: "xsAxp" }]);
    expect(without.needsCreation).toEqual([]);
    expect(without.unproven).toEqual([]);
    expect(without.admitted).toEqual([{ mint: "xsAxp", symbol: "AXPX", issuerId: XS, proof: "allowlist" }]);
    expect(run(undefined).proposed).toMatchObject([{ mint: "xsAxp" }]);
  });

  it("reads creations between passes in supplementRegistry and never calls Helius without a reader", async () => {
    const deps = {
      jupiter: { listTaggedTokens: async () => [...sourcedXs, axp].map((c) => ({ ...c, liquidityUsd: null })) },
      coingecko: { listRwas: async () => [] },
      finnhub: { getProfile: vi.fn(async () => null) },
      readAuthorities: async () => new Map(Object.entries(freeze)),
      readAccounts: async () => new Map<string, ProgramAccount>(),
      issuerLists: [],
      allowlist: new Map<string, AllowEntry>(),
    };
    const baseline = await supplementRegistry(assets(), deps);
    expect(baseline.proposed).toMatchObject([{ mint: "xsAxp" }]);
    const readCreations = vi.fn(async (mints: string[]) => new Map(mints.map((mint) => [mint, signed(XS_DEV, mint)])));
    const proven = await supplementRegistry(assets(), { ...deps, readCreations });
    expect(readCreations).toHaveBeenCalledTimes(1);
    expect(readCreations.mock.calls[0][0]).toEqual([...SOURCED, "xsAxp"].sort());
    expect(proven.added).toMatchObject([{ mint: "xsAxp", rwaId: "american-express" }]);
    expect({ ...proven, added: [], admitted: [] }).toEqual({ ...baseline, proposed: [], added: [], admitted: [], assets: proven.assets });
  });
});

describe("issuers with per-mint authorities", () => {
  const SEC = "securitize-ecosystem";
  const SEC_DEV = SUPPLEMENT_ISSUERS.find((issuer) => issuer.issuerId === SEC)!.creatorKeys[0];
  const SOURCED = ["secApple", "secTesla", "secNvidia"];
  const assets = () => [
    asset("apple", "Apple Inc.", "AAPL", [token("secApple", SEC, "Securitize")]),
    asset("tesla", "Tesla, Inc.", "TSLA", [token("secTesla", SEC, "Securitize")]),
    asset("nvidia", "NVIDIA Corporation", "NVDA", [token("secNvidia", SEC, "Securitize")]),
    asset("uber", "Uber Technologies", "UBER", []),
  ];
  const uber = cand("secUber", "UBER", "Uber - Securitize", "securitize", null, false);
  const authorities = Object.fromEntries([...SOURCED, "secUber"].map((mint) => [mint, auth(`${mint}Freeze`)]));
  const signed = (...signers: string[]): Creation => ({ ok: true, signature: "sig", signers });
  const creations = (candidateSigner: string) =>
    new Map<string, Creation>([...SOURCED.map((mint): [string, Creation] => [mint, signed(SEC_DEV, mint)]), ["secUber", signed(candidateSigner, "secUber")]]);
  const run = (map: Map<string, Creation> | undefined, allow: Record<string, AllowEntry> = {}) =>
    planSupplement({
      assets: assets(),
      candidates: [uber],
      authorities: new Map(Object.entries(authorities)),
      authorityAccounts: new Map(),
      rwas: [],
      profileNames: new Map(),
      allowlist: new Map(Object.entries(allow)),
      creations: map,
    });

  it("admits a mint the issuer's creator key created even though no freeze authority is shared", () => {
    const result = run(creations(SEC_DEV));
    expect(result.added).toMatchObject([{ mint: "secUber", symbol: "UBER", rwaId: "uber", issuerId: SEC }]);
    expect(result.admitted).toEqual([{ mint: "secUber", symbol: "UBER", issuerId: SEC, proof: "creator" }]);
  });

  it("never falls back to the allowlist when the creator proof fails", () => {
    const result = run(creations(ATTACKER), allowAll([uber], SEC));
    expect(result.added).toEqual([]);
    expect(result.proposed).toEqual([]);
    expect(result.rejected).toContainEqual({ mint: "secUber", symbol: "UBER", reason: "creation not signed by the issuer's creator key" });
  });

  it("rejects every candidate when creations are not available", () => {
    const result = run(undefined, allowAll([uber], SEC));
    expect(result.added).toEqual([]);
    expect(result.rejected).toEqual([{ mint: "secUber", symbol: "UBER", reason: "issuer provenance is not established" }]);
  });
});

describe("Tessera names", () => {
  it("strips the T- prefix before placing a pre-IPO token, and has no reviewed creator key to attest with", () => {
    const TS = "tessera-tokenized-pre-ipo-assets";
    const DEV = "TsDev111111111111111111111111111111111111111";
    const preIpo = (id: string, name: string, mint: string) => asset(id, name, null, [token(mint, TS, "Tessera Tokenized Pre-IPO Assets")], id.toUpperCase());
    const assets = [
      preIpo("openai-pre-ipo", "OpenAI (Pre-IPO)", "tsOpenai"),
      preIpo("kalshi-pre-ipo", "Kalshi (Pre-IPO)", "tsKalshi"),
      preIpo("spacex-pre-ipo", "SpaceX (Pre-IPO)", "tsSpacex"),
      asset("databricks-pre-ipo", "Databricks (Pre-IPO)", null, [], "DATABRICKS"),
    ];
    const signed = (mint: string): Creation => ({ ok: true, signature: "sig", signers: [DEV, mint] });
    const mints = ["tsOpenai", "tsKalshi", "tsSpacex", "tsDbx"];
    const sourcedTs = mints.slice(0, 3).map((mint) => cand(mint, "T", "T", "tessera", DEV));
    const result = planSupplement({
      assets,
      candidates: [...sourcedTs, cand("tsDbx", "tDatabrcks", "T-Databricks", "tessera", DEV)],
      authorities: new Map(mints.map((mint) => [mint, auth("TsFreeze1111111111111111111111111111111111")])),
      authorityAccounts: new Map(),
      rwas: [],
      profileNames: new Map(),
      allowlist: new Map(),
      creations: new Map(mints.map((mint) => [mint, signed(mint)])),
    });
    expect(result.added).toEqual([]);
    expect(result.proposed).toMatchObject([{ mint: "tsDbx", rwaId: "databricks-pre-ipo", name: "Databricks", placement: "existing" }]);
  });
});

describe("reviewed creator keys", () => {
  const XS = "xstocks-ecosystem";
  const PINNED = SUPPLEMENT_ISSUERS.find((issuer) => issuer.issuerId === XS)!.creatorKeys[0];
  const RELAYER = "Relayer111111111111111111111111111111111111";
  const FREEZE = "XsFreeze1111111111111111111111111111111111";
  const SOURCED = ["xsApple", "xsTesla", "xsNvidia"];
  const assets = () => [
    asset("apple", "Apple Inc.", "AAPL", [token("xsApple", XS, "xStocks")]),
    asset("tesla", "Tesla, Inc.", "TSLA", [token("xsTesla", XS, "xStocks")]),
    asset("nvidia", "NVIDIA Corporation", "NVDA", [token("xsNvidia", XS, "xStocks")]),
    asset("american-express", "American Express", "AXP", []),
  ];
  const axp = cand("xsAxp", "AXPx", "American Express xStock", "xstocks", null, false);
  const run = (sourcedSigners: string[], candidateSigners: string[]) =>
    planSupplement({
      assets: assets(),
      candidates: [axp],
      authorities: new Map([...SOURCED, "xsAxp"].map((mint) => [mint, auth(FREEZE)])),
      authorityAccounts: new Map(),
      rwas: [],
      profileNames: new Map(),
      allowlist: new Map(),
      creations: new Map<string, Creation>([
        ...SOURCED.map((mint): [string, Creation] => [mint, { ok: true, signature: "s", signers: [...sourcedSigners, mint] }]),
        ["xsAxp", { ok: true, signature: "s", signers: candidateSigners }],
      ]),
    });

  it("never trusts a co-signer that is not a reviewed key, even when it signed every sampled creation", () => {
    const result = run([RELAYER, PINNED], [RELAYER, "xsAxp"]);
    expect(result.added).toEqual([]);
    expect(result.unproven).toContainEqual({ mint: "xsAxp", symbol: "AXPX", issuerId: XS, reason: "creation not signed by a confirmed creator key" });
    expect(result.warnings).toContain(`xStocks: unreviewed key ${RELAYER} co-signed sampled creations`);
  });

  it("warns and attests nothing when the reviewed key no longer matches the sourced creations", () => {
    const result = run([RELAYER], [PINNED, "xsAxp"]);
    expect(result.added).toEqual([]);
    expect(result.warnings).toContain("xStocks: no reviewed creator key signed 3 sampled creations, so no mint is creator-attested");
  });

  it("admits when the reviewed key signed alongside a relayer", () => {
    expect(run([RELAYER, PINNED], [RELAYER, PINNED, "xsAxp"]).added).toMatchObject([{ mint: "xsAxp" }]);
  });

  it("requires the issuer's name affix for per-mint issuers", () => {
    const SEC = "securitize-ecosystem";
    const key = SUPPLEMENT_ISSUERS.find((issuer) => issuer.issuerId === SEC)!.creatorKeys[0];
    const sec = ["s1", "s2", "s3"];
    const result = planSupplement({
      assets: [...sec.map((mint) => asset(mint, mint, mint.toUpperCase(), [token(mint, SEC, "Securitize")])), asset("uber", "Uber Technologies", "UBER", [])],
      candidates: [cand("sFund", "UBER", "Uber Money Market Fund", "securitize", null, false)],
      authorities: new Map([...sec, "sFund"].map((mint) => [mint, auth(`${mint}F`)])),
      authorityAccounts: new Map(),
      rwas: [],
      profileNames: new Map(),
      allowlist: new Map(),
      creations: new Map([...sec, "sFund"].map((mint): [string, Creation] => [mint, { ok: true, signature: "s", signers: [key, mint] }])),
    });
    expect(result.added).toEqual([]);
    expect(result.rejected).toEqual([{ mint: "sFund", symbol: "UBER", reason: "name lacks the Securitize affix" }]);
  });
});
