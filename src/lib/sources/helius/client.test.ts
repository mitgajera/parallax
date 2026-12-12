import { describe, expect, it, vi } from "vitest";
import { createHeliusClient, DAS_PAGE_LIMIT } from "./client";
import { HeliusError } from "./http";

const KEY = "test-key-0000-0000-0000";
const OWNER = "9WzDXwBbmkg8ZTbNMqUxvQRAyrZzDsGYdLVL9zYtAWWM";
const NVDAX = "Xsc9qvGR1efVDFGLrVsmkzv3qi45LTBjeUKSPmx9qEh";
const TSLAX = "XsDoVfqeBukxuZHWhdvWHBhgEHjGNst4MLodqsJHzoB";

function rpc(items: unknown[]): Response {
  return Response.json({ jsonrpc: "2.0", id: "parallax-holdings", result: { total: items.length, limit: DAS_PAGE_LIMIT, page: 1, items } });
}

function filler(n: number): unknown[] {
  return Array.from({ length: n }, (_, i) => ({ id: `F${String(i).padStart(5, "1")}${"z".repeat(34)}`, token_info: { balance: 1, decimals: 0 } }));
}

describe("helius DAS client", () => {
  it("returns raw fungible balances keyed by mint and skips unusable items", async () => {
    const fetchImpl = vi.fn(async () =>
      rpc([
        { id: NVDAX, interface: "FungibleToken", token_info: { balance: 200_000_000, decimals: 8, token_program: "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb" } },
        { id: TSLAX, token_info: { balance: "123456789012345678901", decimals: 8 } },
        { id: "not-a-mint", token_info: { balance: 5, decimals: 0 } },
        { id: OWNER, token_info: { balance: 0, decimals: 6 } },
        { id: "So11111111111111111111111111111111111111112", token_info: { balance: 2 ** 60, decimals: 9 } },
        { id: "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263" },
        "garbage",
      ]),
    );
    const result = await createHeliusClient({ apiKey: KEY, fetchImpl }).getFungibleBalances(OWNER);
    expect(result.complete).toBe(true);
    expect([...result.balances.values()]).toEqual([
      { mint: NVDAX, amountRaw: 200_000_000n, decimals: 8 },
      { mint: TSLAX, amountRaw: 123456789012345678901n, decimals: 8 },
    ]);
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toContain("mainnet.helius-rpc.com");
    expect(JSON.parse(String(init.body))).toMatchObject({ method: "searchAssets", params: { ownerAddress: OWNER, tokenType: "fungible", page: 1, limit: DAS_PAGE_LIMIT } });
  });

  it("paginates until a short page and stops at the page cap, reporting incomplete", async () => {
    const pages = vi.fn(async () => rpc(filler(DAS_PAGE_LIMIT)));
    const capped = await createHeliusClient({ apiKey: KEY, fetchImpl: pages, maxPages: 2 }).getFungibleBalances(OWNER);
    expect(pages).toHaveBeenCalledTimes(2);
    expect(capped.complete).toBe(false);

    let call = 0;
    const twoPages = vi.fn(async () => rpc(++call === 1 ? filler(DAS_PAGE_LIMIT) : [{ id: NVDAX, token_info: { balance: 1, decimals: 8 } }]));
    const full = await createHeliusClient({ apiKey: KEY, fetchImpl: twoPages, maxPages: 3 }).getFungibleBalances(OWNER);
    expect(twoPages).toHaveBeenCalledTimes(2);
    expect(full.complete).toBe(true);
    expect(full.balances.get(NVDAX)?.amountRaw).toBe(1n);
  });

  it("rejects unexpected shapes, RPC errors and HTTP failures without leaking the key", async () => {
    const cases: Array<() => Response> = [
      () => Response.json({ result: { items: "nope" } }),
      () => Response.json({ jsonrpc: "2.0", error: { code: -32000, message: `bad key ${KEY}` } }),
      () => new Response(`upstream says ${KEY}`, { status: 500 }),
      () => new Response("not json", { status: 200 }),
    ];
    for (const make of cases) {
      const client = createHeliusClient({ apiKey: KEY, fetchImpl: vi.fn(async () => make()) });
      const error = await client.getFungibleBalances(OWNER).catch((e: unknown) => e);
      expect(error).toBeInstanceOf(HeliusError);
      expect(String((error as Error).message)).not.toContain(KEY);
    }
  });

  it("caps the response size and maps network failures", async () => {
    const huge = new Response("x".repeat(64), { headers: { "content-length": String(64 * 1024 * 1024) } });
    await expect(createHeliusClient({ apiKey: KEY, fetchImpl: vi.fn(async () => huge) }).getFungibleBalances(OWNER)).rejects.toThrow(/too large/);
    const down = vi.fn(async () => Promise.reject(new TypeError(`fetch failed for ${KEY}`)));
    const error = await createHeliusClient({ apiKey: KEY, fetchImpl: down }).getFungibleBalances(OWNER).catch((e: unknown) => e);
    expect(error).toMatchObject({ name: "HeliusError", status: 0 });
    expect((error as Error).message).not.toContain(KEY);
  });

  it("refuses invalid owners before calling upstream", async () => {
    const fetchImpl = vi.fn();
    await expect(createHeliusClient({ apiKey: KEY, fetchImpl }).getFungibleBalances("bad")).rejects.toThrow(RangeError);
    expect(fetchImpl).not.toHaveBeenCalled();
  });
});
