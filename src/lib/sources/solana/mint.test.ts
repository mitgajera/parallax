import { describe, expect, it, vi } from "vitest";
import { createMintDecimalsReader, MintAccountError, readMintAuthorities } from "./mint";

const MINT = "Xsc9qvGR1efVDFGLrVsmkzv3qi45LTBjeUKSPmx9qEh";

function rpcReply(value: unknown, status = 200) {
  return new Response(JSON.stringify({ jsonrpc: "2.0", id: 1, result: { context: { slot: 1 }, value } }), { status });
}

const mintValue = (owner: string, decimals = 8) => ({ owner, data: { program: "spl-token-2022", parsed: { type: "mint", info: { decimals } } } });

describe("createMintDecimalsReader", () => {
  it("reads decimals once per mint and caches them", async () => {
    const fetchImpl = vi.fn<typeof fetch>(async () => rpcReply(mintValue("TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb")));
    const read = createMintDecimalsReader({ fetchImpl });
    await expect(read(MINT)).resolves.toBe(8);
    await expect(read(MINT)).resolves.toBe(8);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    const body = JSON.parse(String(fetchImpl.mock.calls[0][1]?.body));
    expect(body).toMatchObject({ method: "getAccountInfo", params: [MINT, { encoding: "jsonParsed" }] });
  });

  it("refuses accounts that are not mints of a token program", async () => {
    const read = createMintDecimalsReader({ fetchImpl: async () => rpcReply(mintValue("11111111111111111111111111111111")) });
    await expect(read(MINT)).rejects.toBeInstanceOf(MintAccountError);
    const missing = createMintDecimalsReader({ fetchImpl: async () => rpcReply(null) });
    await expect(missing(MINT)).rejects.toBeInstanceOf(MintAccountError);
  });

  it("does not cache failures", async () => {
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(new Response("busy", { status: 429 }))
      .mockResolvedValueOnce(rpcReply(mintValue("TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA", 6)));
    const read = createMintDecimalsReader({ fetchImpl });
    await expect(read(MINT)).rejects.toThrow("RPC returned 429");
    await expect(read(MINT)).resolves.toBe(6);
  });
});

describe("readMintAuthorities", () => {
  const FREEZE = "2cVYpagTt7ZGc3mmTXBa7fAznUtx5DUu6aCq8uVDaf4a";
  const T22 = "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb";
  const mint = (owner: string, info: Record<string, unknown>, type = "mint") => ({ owner, data: { program: "spl-token-2022", parsed: { type, info } } });

  it("reads authorities, skipping missing, foreign-owned and malformed accounts", async () => {
    const fetchImpl = vi.fn<typeof fetch>(async () =>
      rpcReply([
        mint(T22, { freezeAuthority: FREEZE, mintAuthority: null }),
        null,
        mint("11111111111111111111111111111111", { freezeAuthority: FREEZE }),
        mint(T22, { freezeAuthority: 42 }),
        mint(T22, { freezeAuthority: FREEZE }, "account"),
      ]),
    );
    const result = await readMintAuthorities(["a1", "a2", "a3", "a4", "a5"], { fetchImpl });
    expect([...result]).toEqual([["a1", { program: T22, mintAuthority: null, freezeAuthority: FREEZE }]]);
    const body = JSON.parse(String(fetchImpl.mock.calls[0][1]?.body));
    expect(body).toMatchObject({ method: "getMultipleAccounts", params: [["a1", "a2", "a3", "a4", "a5"], { encoding: "jsonParsed" }] });
  });

  it("batches by 100 and dedupes", async () => {
    const fetchImpl = vi.fn<typeof fetch>(async (_url, init) => {
      const ids = JSON.parse(String(init?.body)).params[0] as string[];
      return rpcReply(ids.map(() => null));
    });
    await readMintAuthorities([...Array.from({ length: 150 }, (_, i) => `m${i}`), "m0"], { fetchImpl });
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  it("fails on HTTP errors, RPC errors and length mismatches", async () => {
    await expect(readMintAuthorities(["a"], { fetchImpl: async () => new Response("busy", { status: 429 }) })).rejects.toThrow("RPC returned 429");
    await expect(
      readMintAuthorities(["a"], { fetchImpl: async () => new Response(JSON.stringify({ jsonrpc: "2.0", id: 1, error: { code: -32005, message: "x" } })) }),
    ).rejects.toThrow("unexpected body");
    await expect(readMintAuthorities(["a", "b"], { fetchImpl: async () => rpcReply([null]) })).rejects.toThrow("unexpected body");
  });
});
