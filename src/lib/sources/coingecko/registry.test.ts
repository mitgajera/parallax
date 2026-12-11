import { describe, expect, it } from "vitest";
import type { Asset } from "@/lib/domain/types";
import { createCoinGeckoClient } from "./client";
import { applyReferenceOverrides, buildRegistry, buildRegistryWithReport, isSolanaMint, sortRegistry } from "./registry";
import { routedFetch, TEST_API_KEY } from "./test-utils";

const routes: Record<string, string> = {
  "/rwas/list?asset_type=stock": "rwas-list-stock.json",
  "/rwas/list?asset_type=etf": "rwas-list-etf.json",
  "/rwas/list?asset_type=commodity": "rwas-list-commodity.json",
  "/rwas/issuers/list": "issuers-list.json",
  "/rwas/issuers/xstocks-ecosystem": "issuer-xstocks-ecosystem.json",
  "/rwas/issuers/ondo-tokenized-assets": "issuer-ondo-tokenized-assets.json",
  "/rwas/issuers/backpack-securities-ecosystem": "issuer-backpack-securities-ecosystem.json",
  "/rwas/issuers/paxos-ecosystem": "issuer-paxos-ecosystem.json",
  "/rwas/issuers/republic-tokenized-pre-ipo-assets": "issuer-republic-tokenized-pre-ipo-assets.json",
  "/rwas/issuers/tessera-tokenized-pre-ipo-assets": "issuer-tessera-tokenized-pre-ipo-assets.json",
  "/rwas/issuers/prestocks-ecosystem": "issuer-prestocks-ecosystem.json",
  "/rwas/issuers/bstocks-ecosystem": "issuer-bstocks-ecosystem.json",
  "/rwas/nvidia": "rwa-nvidia.json",
  "/rwas/gold": "rwa-gold.json",
  "/rwas/openai-pre-ipo": "rwa-openai.json",
  "/rwas/biogen": "rwa-biogen.json",
};

function makeClient(overrides: Record<string, string> = {}) {
  const fetchImpl = routedFetch({ ...routes, ...overrides });
  const client = createCoinGeckoClient({ apiKey: TEST_API_KEY, fetchImpl, minIntervalMs: 0, sleep: async () => {} });
  return { client, fetchImpl };
}

const byId = (assets: Asset[], id: string) => assets.find((a) => a.rwaId === id);

describe("buildRegistry", () => {
  it("keeps only RWAs with Solana tokenizations and only their Solana tokens", async () => {
    const { client } = makeClient();
    const assets = await buildRegistry(client);
    expect(assets.map((a) => a.rwaId)).toEqual(["gold", "biogen", "nvidia", "openai-pre-ipo"]);
    const nvidia = byId(assets, "nvidia")!;
    expect(nvidia).toMatchObject({ name: "Nvidia", ticker: "NVDA", assetClass: "stock", referenceSymbol: "NVDA" });
    expect(nvidia.tokens.map((t) => [t.coinId, t.issuerId, t.mint])).toEqual([
      ["nvidia-backpack-securities", "backpack-securities-ecosystem", "NVDAVuiB7hwd3m5Wa1JuHNovPaPG6BH1QNztbKFxNjv"],
      ["nvidia-ondo-tokenized-stock", "ondo-tokenized-assets", "gEGtLTPNQ7jcg25zTetkbmF7teoDLcrfTnQfmn2ondo"],
      ["nvidia-xstock", "xstocks-ecosystem", "Xsc9qvGR1efVDFGLrVsmkzv3qi45LTBjeUKSPmx9qEh"],
    ]);
    expect(nvidia.tokens.find((t) => t.coinId === "nvidia-xstock")?.symbol).toBe("NVDAX");
    for (const asset of assets) for (const token of asset.tokens) expect(isSolanaMint(token.mint)).toBe(true);
  });

  it("maps gold to XAU and pre-IPO only assets to a null reference", async () => {
    const { client } = makeClient();
    const assets = await buildRegistry(client);
    const gold = byId(assets, "gold")!;
    expect(gold.referenceSymbol).toBe("XAU");
    expect(gold.tokens.map((t) => t.coinId)).toContain("pax-gold");
    expect(gold.tokens).toHaveLength(6);
    const openai = byId(assets, "openai-pre-ipo")!;
    expect(openai.referenceSymbol).toBeNull();
    expect(openai.tokens.map((t) => t.issuerId).sort()).toEqual([
      "prestocks-ecosystem",
      "republic-tokenized-pre-ipo-assets",
      "tessera-tokenized-pre-ipo-assets",
    ]);
    expect(byId(assets, "biogen")?.referenceSymbol).toBe("BIIB");
  });

  it("verifies links with getRwa and fetches only matching RWAs", async () => {
    const { client, fetchImpl } = makeClient();
    const report = await buildRegistryWithReport(client);
    const fetchedRwas = fetchImpl.mock.calls
      .map(([input]) => new URL(String(input)).pathname)
      .filter((p) => /^\/api\/v3\/rwas\/[^/]+$/.test(p) && !p.endsWith("/list"));
    expect(fetchedRwas.sort()).toEqual([
      "/api/v3/rwas/biogen",
      "/api/v3/rwas/gold",
      "/api/v3/rwas/nvidia",
      "/api/v3/rwas/openai-pre-ipo",
    ]);
    expect(report.unlinkedSolanaCoins).toEqual([]);
    expect(report.failedRwaIds).toEqual([]);
    expect(report.rwaFetches).toBe(4);
    expect(client.callCount).toBe(3 + 1 + 8 + 4);
  });

  it("reports RWAs whose fetch fails instead of silently dropping them", async () => {
    const { client } = makeClient({ "/rwas/biogen": "missing.json" });
    const report = await buildRegistryWithReport(client);
    expect(report.failedRwaIds).toEqual(["biogen"]);
    expect(report.unlinkedSolanaCoins.map((c) => c.coinId)).toEqual(["biogen-xstock"]);
    expect(byId(report.assets, "biogen")).toBeUndefined();
  });

  it("sorts assets by class then id and tokens by issuer then mint", () => {
    const token = (issuerName: string, mint: string) => ({ coinId: mint, symbol: "X", issuerId: null, issuerName, mint });
    const sorted = sortRegistry([
      { rwaId: "b", name: "B", ticker: "B", assetClass: "stock", referenceSymbol: "B", tokens: [token("Z", "2"), token("A", "9"), token("A", "1")] },
      { rwaId: "a", name: "A", ticker: "A", assetClass: "stock", referenceSymbol: "A", tokens: [] },
      { rwaId: "z", name: "Z", ticker: "Z", assetClass: "etf", referenceSymbol: "Z", tokens: [] },
    ]);
    expect(sorted.map((a) => a.rwaId)).toEqual(["z", "a", "b"]);
    expect(sorted[2].tokens.map((t) => `${t.issuerName}${t.mint}`)).toEqual(["A1", "A9", "Z2"]);
  });

  it("validates Solana mints as base58 of 32 to 44 chars", () => {
    expect(isSolanaMint("Xsc9qvGR1efVDFGLrVsmkzv3qi45LTBjeUKSPmx9qEh")).toBe(true);
    expect(isSolanaMint("0xc845b2894dbddd03858fd2d643b4ef725fe0849d")).toBe(false);
    expect(isSolanaMint("short")).toBe(false);
    expect(isSolanaMint("Xsc9qvGR1efVDFGLrVsmkzv3qi45LTBjeUKSPmx9qE0")).toBe(false);
    expect(isSolanaMint("")).toBe(false);
    expect(isSolanaMint(null)).toBe(false);
  });
});

describe("applyReferenceOverrides", () => {
  const asset = (rwaId: string, referenceSymbol: string | null): Asset => ({ rwaId, name: rwaId, ticker: rwaId.toUpperCase(), assetClass: "stock", referenceSymbol, tokens: [] });

  it("replaces or clears the reference symbol only for overridden assets", () => {
    const result = applyReferenceOverrides([asset("spacex", "SPCX"), asset("nvidia", "NVDA"), asset("renamed", "OLD")], {
      spacex: { referenceSymbol: null, reason: "ticker belongs to another company" },
      renamed: { referenceSymbol: "NEW", reason: "ticker changed" },
    });
    expect(result.map((a) => a.referenceSymbol)).toEqual([null, "NVDA", "NEW"]);
  });
});
