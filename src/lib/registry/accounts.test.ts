import { describe, expect, it, vi } from "vitest";
import { readProgramAccounts } from "./accounts";

const A = "AXPgyGSi8MQSYxVZ9pUbGfE7k5pJwAyEtbPXQ7v332Bp";
const B = "FewRXXTzV2WwigvTQNsVanhEmCM9wzfNvoT1divNtbVH";
const reply = (value: unknown) => vi.fn(async () => new Response(JSON.stringify({ jsonrpc: "2.0", id: 1, result: { value } }), { status: 200 }));

describe("readProgramAccounts", () => {
  it("decodes owners and data, skips missing accounts and invalid addresses", async () => {
    const fetchImpl = reply([{ owner: B, data: [Buffer.from([1, 2, 3]).toString("base64"), "base64"] }, null]);
    const result = await readProgramAccounts([A, B, A, "not-a-key"], { fetchImpl: fetchImpl as typeof fetch });
    const init = (fetchImpl.mock.calls[0] as unknown[])[1] as RequestInit;
    expect(JSON.parse(String(init.body)).params[0]).toEqual([A, B]);
    expect([...result.keys()]).toEqual([A]);
    expect(result.get(A)).toEqual({ owner: B, data: Uint8Array.from([1, 2, 3]) });
  });

  it("rejects a response whose length does not match the request", async () => {
    await expect(readProgramAccounts([A, B], { fetchImpl: reply([null]) as typeof fetch })).rejects.toThrow("unexpected body");
  });

  it("rejects an invalid owner or a non-base64 encoding", async () => {
    await expect(readProgramAccounts([A], { fetchImpl: reply([{ owner: "0wner", data: ["", "base64"] }]) as typeof fetch })).rejects.toThrow("unexpected body");
    await expect(readProgramAccounts([A], { fetchImpl: reply([{ owner: B, data: ["", "jsonParsed"] }]) as typeof fetch })).rejects.toThrow("unexpected body");
  });

  it("fails on an HTTP error", async () => {
    const fetchImpl = vi.fn(async () => new Response("", { status: 503 }));
    await expect(readProgramAccounts([A], { fetchImpl: fetchImpl as typeof fetch })).rejects.toThrow("RPC returned 503");
  });
});
