import { describe, expect, it, vi } from "vitest";
import { base58Decode, base58Encode } from "@/lib/sources/solana/base58";
import { createHeliusRpc } from "@/lib/sources/helius/rpc";
import { listIssuerRecords } from "./onchain";
import { SUPPLEMENT_ISSUERS } from "./supplement";

const KEY = "test-key-0000-0000-0000";
const PROGRAM = "FewRXXTzV2WwigvTQNsVanhEmCM9wzfNvoT1divNtbVH";
const key = (n: number) => base58Encode(new Uint8Array(32).fill(n));
const record = (n: number, mint: string) => ({
  pubkey: key(n),
  account: { owner: PROGRAM, data: [Buffer.from(base58Decode(mint)).toString("base64"), "base64"] },
});
const meta = (mint: string, symbol: string | null, name: string | null, supply: number) => ({
  id: mint,
  content: { metadata: { symbol, name } },
  token_info: { supply },
});

describe("listIssuerRecords", () => {
  it("nominates every record of a pinned issuance program that has supply and a symbol, tagged for its issuer", async () => {
    const [MTB, ZERO, NAMELESS] = [11, 12, 13].map(key);
    const methods: string[] = [];
    const fetchImpl = vi.fn(async (_url: string | URL | Request, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body)) as { method: string; params: unknown };
      methods.push(body.method);
      const result =
        body.method === "getProgramAccountsV2"
          ? { accounts: [record(1, MTB), record(2, ZERO), record(3, NAMELESS)], paginationKey: null }
          : [meta(MTB, "MTB", "M&T Bank - Backpack Securities", 10), meta(ZERO, "ZRO", "Zero - Backpack Securities", 0), meta(NAMELESS, null, null, 4)];
      return Response.json({ jsonrpc: "2.0", id: 1, result });
    });
    const backpack = SUPPLEMENT_ISSUERS.filter((issuer) => issuer.tag === "backpack");
    const result = await listIssuerRecords(createHeliusRpc({ apiKey: KEY, fetchImpl }), backpack);
    expect(methods).toEqual(["getProgramAccountsV2", "getAssetBatch"]);
    expect(result.candidates).toEqual([{ mint: MTB, symbol: "MTB", name: "M&T Bank - Backpack Securities", tags: ["backpack"], isVerified: false, dev: null }]);
    expect(result.reports).toEqual([
      { issuerId: "backpack-securities-ecosystem", source: "program", records: 3, complete: true, withSupply: 1, withoutMetadata: 1, withoutAffix: 0 },
    ]);
  });

  it("nominates tokens listed under each pinned metadata authority and pages through them", async () => {
    const issuer = { ...SUPPLEMENT_ISSUERS.find((i) => i.tag === "securitize")!, metadataAuthorities: [key(40)] };
    const page1 = Array.from({ length: 1000 }, (_, i) => meta(base58Encode(Uint8Array.from({ length: 32 }, (_, j) => (j === 0 ? 1 + (i % 200) : 1 + Math.floor(i / 200)))), "T", "T - Securitize", 0));
    const bodies: Array<{ method: string; params: Record<string, unknown> }> = [];
    const fetchImpl = vi.fn(async (_url: string | URL | Request, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body)) as { method: string; params: Record<string, unknown> };
      bodies.push(body);
      const items = body.params.page === 1 ? page1 : [meta(key(21), "UBER", "Uber - Securitize", 765), meta(key(22), "TEST", "TEST", 5)];
      return Response.json({ jsonrpc: "2.0", id: 1, result: { total: items.length, items } });
    });
    const result = await listIssuerRecords(createHeliusRpc({ apiKey: KEY, fetchImpl }), [issuer]);
    expect(bodies.map((b) => [b.method, b.params.authorityAddress, b.params.page])).toEqual([
      ["getAssetsByAuthority", key(40), 1],
      ["getAssetsByAuthority", key(40), 2],
    ]);
    expect(result.candidates).toEqual([{ mint: key(21), symbol: "UBER", name: "Uber - Securitize", tags: ["securitize"], isVerified: false, dev: null }]);
    expect(result.reports).toEqual([{ issuerId: "securitize-ecosystem", source: "metadata authority", records: 1002, complete: true, withSupply: 1, withoutMetadata: 0, withoutAffix: 1 }]);
  });

  it("calls nothing for issuers with no pinned program or metadata authority", async () => {
    const fetchImpl = vi.fn();
    const bare = SUPPLEMENT_ISSUERS.map((issuer) => ({ ...issuer, mintProgram: null, metadataAuthorities: [] }));
    const result = await listIssuerRecords(createHeliusRpc({ apiKey: KEY, fetchImpl }), bare);
    expect(fetchImpl).not.toHaveBeenCalled();
    expect(result).toEqual({ candidates: [], reports: [] });
  });
});
