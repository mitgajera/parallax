import { describe, expect, it, vi } from "vitest";
import { base58Decode, base58Encode } from "@/lib/sources/solana/base58";
import { enumerateProgramRecords, GPA_PAGE_LIMIT, readTokenMetadata } from "./discovery";
import { createHeliusRpc } from "./rpc";

const KEY = "test-key-0000-0000-0000";
const PROGRAM = "FewRXXTzV2WwigvTQNsVanhEmCM9wzfNvoT1divNtbVH";
const FILTER = { program: PROGRAM, discriminator: "8fad24ffc0b9dc3e", offset: 40 };
const key = (n: number) => base58Encode(new Uint8Array(32).fill(n));
const account = (address: string, mint: string, owner = PROGRAM) => ({
  pubkey: address,
  account: { owner, data: [Buffer.from(base58Decode(mint)).toString("base64"), "base64"], space: 80 },
});

type Handler = (method: string, params: unknown) => unknown;
function fakeRpc(handler: Handler) {
  const bodies: Array<{ method: string; params: unknown }> = [];
  const fetchImpl = vi.fn(async (_url: string | URL | Request, init?: RequestInit) => {
    const body = JSON.parse(String(init?.body)) as { method: string; params: unknown };
    bodies.push(body);
    const result = handler(body.method, body.params);
    return result instanceof Response ? result : Response.json({ jsonrpc: "2.0", id: 1, result });
  });
  return { rpc: createHeliusRpc({ apiKey: KEY, fetchImpl }), bodies };
}

describe("enumerateProgramRecords", () => {
  it("filters on the discriminator, slices only the mint bytes and follows the pagination key", async () => {
    const pages = [
      { accounts: [account(key(1), key(11)), account(key(2), key(12))], paginationKey: "next" },
      { accounts: [account(key(3), key(13)), account(key(4), key(14), key(99))], paginationKey: null },
    ];
    let page = 0;
    const { rpc, bodies } = fakeRpc(() => pages[page++]);
    const result = await enumerateProgramRecords(rpc, FILTER);
    expect(result).toEqual({
      records: [
        { address: key(1), mint: key(11) },
        { address: key(2), mint: key(12) },
        { address: key(3), mint: key(13) },
      ],
      complete: true,
      paged: true,
    });
    const [first, second] = bodies.map((b) => b.params as [string, Record<string, unknown>]);
    expect(bodies.map((b) => b.method)).toEqual(["getProgramAccountsV2", "getProgramAccountsV2"]);
    expect(first[0]).toBe(PROGRAM);
    expect(first[1]).toMatchObject({
      encoding: "base64",
      limit: GPA_PAGE_LIMIT,
      dataSlice: { offset: 40, length: 32 },
      filters: [{ memcmp: { offset: 0, bytes: Buffer.from("8fad24ffc0b9dc3e", "hex").toString("base64"), encoding: "base64" } }],
    });
    expect(first[1].paginationKey).toBeUndefined();
    expect(second[1].paginationKey).toBe("next");
  });

  it("keeps paging through empty pages while a pagination key comes back", async () => {
    const pages = [
      { accounts: [], paginationKey: "scan" },
      { accounts: [account(key(1), key(11))], paginationKey: null },
    ];
    let page = 0;
    const { rpc, bodies } = fakeRpc(() => pages[page++]);
    expect((await enumerateProgramRecords(rpc, FILTER)).records).toEqual([{ address: key(1), mint: key(11) }]);
    expect(bodies).toHaveLength(2);
  });

  it("reports an incomplete enumeration at the page bound", async () => {
    const { rpc, bodies } = fakeRpc(() => ({ accounts: [account(key(1), key(11))], paginationKey: "more" }));
    const result = await enumerateProgramRecords(rpc, FILTER, 3);
    expect(bodies).toHaveLength(3);
    expect(result.complete).toBe(false);
  });

  it("falls back to plain getProgramAccounts when V2 is not offered", async () => {
    const { rpc, bodies } = fakeRpc((method) =>
      method === "getProgramAccountsV2" ? Response.json({ error: { code: -32601, message: "Method not found" } }) : [account(key(1), key(11))],
    );
    const result = await enumerateProgramRecords(rpc, FILTER);
    expect(result).toEqual({ records: [{ address: key(1), mint: key(11) }], complete: true, paged: false });
    expect((bodies[1].params as [string, Record<string, unknown>])[1]).not.toHaveProperty("limit");
  });

  it("drops records whose slice is not a 32 byte key and rejects malformed filters", async () => {
    const short = { pubkey: key(2), account: { owner: PROGRAM, data: [Buffer.alloc(8).toString("base64"), "base64"] } };
    const { rpc } = fakeRpc(() => ({ accounts: [short, account(key(1), key(11))], paginationKey: null }));
    expect((await enumerateProgramRecords(rpc, FILTER)).records).toEqual([{ address: key(1), mint: key(11) }]);
    await expect(enumerateProgramRecords(rpc, { ...FILTER, discriminator: "zz" })).rejects.toThrow(RangeError);
  });
});

describe("readTokenMetadata", () => {
  it("returns symbol, name and supply per requested mint and ignores the rest", async () => {
    const { rpc } = fakeRpc(() => [
      { id: key(11), content: { metadata: { symbol: "MTB\0", name: "M&T Bank - Backpack Securities" } }, token_info: { supply: 5 } },
      { id: key(12), content: {}, token_info: { supply: "0" } },
      { id: key(50), content: { metadata: { symbol: "X", name: "Not asked" } } },
      null,
      "junk",
    ]);
    const result = await readTokenMetadata(rpc, [key(11), key(12), "bad"]);
    expect([...result.values()]).toEqual([
      { mint: key(11), symbol: "MTB", name: "M&T Bank - Backpack Securities", supply: 5n },
      { mint: key(12), symbol: null, name: null, supply: 0n },
    ]);
  });
});
