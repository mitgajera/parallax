import { describe, expect, it, vi } from "vitest";
import { createMintDecimalsReader, MintAccountError } from "./mint";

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
