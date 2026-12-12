import { describe, expect, it, vi } from "vitest";
import { createCoinGeckoClient, ONCHAIN_PRICE_BATCH_SIZE } from "./client";
import { TEST_API_KEY } from "./test-utils";

const ALPHABET = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";

function mintAt(i: number): string {
  let suffix = "";
  let n = i;
  for (let k = 0; k < 4; k++) {
    suffix = ALPHABET[n % ALPHABET.length] + suffix;
    n = Math.floor(n / ALPHABET.length);
  }
  return `Mint${"1".repeat(36)}${suffix}`;
}

type Values = Record<string, string | null>;

function respond(body: (mints: string[]) => unknown) {
  return vi.fn(async (input: string | URL | Request) => {
    const url = new URL(String(input));
    const mints = decodeURIComponent(url.pathname.split("/").at(-1)!).split(",");
    return new Response(JSON.stringify(body(mints)), { status: 200, headers: { "content-type": "application/json" } });
  });
}

function priced(prices: Values, reserves: Values = {}) {
  return { data: { id: "x", type: "simple_token_price", attributes: { token_prices: prices, total_reserve_in_usd: reserves } } };
}

function client(fetchImpl: ReturnType<typeof respond>) {
  return createCoinGeckoClient({ apiKey: TEST_API_KEY, fetchImpl, minIntervalMs: 0, sleep: async () => {} });
}

describe("getOnchainTokenPrices", () => {
  it("calls the Solana onchain token price endpoint with reserves and the key only in the header", async () => {
    const mint = mintAt(1);
    const fetchImpl = respond(() => priced({ [mint]: "101.25" }, { [mint]: "5000.5" }));
    const result = await client(fetchImpl).getOnchainTokenPrices([mint]);
    expect(result.get(mint)).toEqual({ priceUsd: 101.25, reserveUsd: 5000.5 });
    const [input, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    const url = new URL(input);
    expect(url.pathname).toBe(`/api/v3/onchain/simple/networks/solana/token_price/${mint}`);
    expect(url.searchParams.get("include_total_reserve_in_usd")).toBe("true");
    expect(input).not.toContain(TEST_API_KEY);
    expect((init.headers as Record<string, string>)["x-cg-pro-api-key"]).toBe(TEST_API_KEY);
  });

  it("chunks addresses into batches of the documented maximum and dedupes them", async () => {
    const mints = Array.from({ length: ONCHAIN_PRICE_BATCH_SIZE * 2 + 5 }, (_, i) => mintAt(i));
    const fetchImpl = respond((batch) => priced(Object.fromEntries(batch.map((m) => [m, "2"])), Object.fromEntries(batch.map((m) => [m, "10"]))));
    const cg = client(fetchImpl);
    const result = await cg.getOnchainTokenPrices([...mints, mints[0]]);
    expect(fetchImpl).toHaveBeenCalledTimes(3);
    const sizes = fetchImpl.mock.calls.map(([input]) => decodeURIComponent(new URL(String(input)).pathname.split("/").at(-1)!).split(",").length);
    expect(sizes).toEqual([ONCHAIN_PRICE_BATCH_SIZE, ONCHAIN_PRICE_BATCH_SIZE, 5]);
    expect(result.size).toBe(mints.length);
    expect(cg.callCount).toBe(3);
  });

  it("drops null, NaN, negative, zero, malformed and reserve-less entries and ignores unrequested mints", async () => {
    const [a, b, c, d, e, f, g, h, stranger] = Array.from({ length: 9 }, (_, i) => mintAt(i));
    const fetchImpl = respond(() =>
      priced(
        { [a]: "1.5", [b]: null, [c]: "NaN", [d]: "-3", [e]: "0", [f]: "12abc", [g]: "4", [h]: "Infinity", [stranger]: "9" },
        { [a]: "100", [b]: "100", [c]: "100", [d]: "100", [e]: "100", [f]: "100", [g]: "0.0", [h]: "100", [stranger]: "100" },
      ),
    );
    const result = await client(fetchImpl).getOnchainTokenPrices([a, b, c, d, e, f, g, h]);
    expect([...result.keys()]).toEqual([a]);
  });

  it("rejects a malformed body as a whole", async () => {
    const mint = mintAt(1);
    for (const body of [{ data: null }, priced({ [mint]: 5 as unknown as string }), { token_prices: { [mint]: "1" } }]) {
      await expect(client(respond(() => body)).getOnchainTokenPrices([mint])).rejects.toThrow(/Unexpected response shape/);
    }
  });

  it("validates addresses before calling out and skips the call for an empty list", async () => {
    const fetchImpl = respond(() => priced({}));
    const cg = client(fetchImpl);
    await expect(cg.getOnchainTokenPrices(["../../simple/price"])).rejects.toThrow(/Invalid Solana/);
    await expect(cg.getOnchainTokenPrices([`${mintAt(1)},0xdead`])).rejects.toThrow(/Invalid Solana/);
    await expect(cg.getOnchainTokenPrices([])).resolves.toEqual(new Map());
    expect(fetchImpl).not.toHaveBeenCalled();
  });
});
