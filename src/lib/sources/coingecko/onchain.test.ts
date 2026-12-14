import { describe, expect, it, vi } from "vitest";
import { createOnchainClient } from "./onchain";
import { routedFetch, TEST_API_KEY } from "./test-utils";

const MINT = "Xsc9qvGR1efVDFGLrVsmkzv3qi45LTBjeUKSPmx9qEh";
const base = `/onchain/networks/solana/tokens/${MINT}`;
const routes = {
  [`${base}/trades`]: "onchain-token-trades.json",
  [`${base}/ohlcv/hour`]: "onchain-token-ohlcv.json",
  [`${base}/top_holders`]: "onchain-top-holders.json",
  [`${base}/holders_chart`]: "onchain-holders-chart.json",
};

function setup() {
  const fetchImpl = routedFetch(routes);
  const client = createOnchainClient({ apiKey: TEST_API_KEY, fetchImpl, minIntervalMs: 0, sleep: async () => {} });
  const lastUrl = () => new URL(String(fetchImpl.mock.calls.at(-1)![0]));
  return { client, fetchImpl, lastUrl };
}

describe("createOnchainClient", () => {
  it("requires an API key", () => {
    expect(() => createOnchainClient({ apiKey: "" })).toThrow();
  });

  it("fetches token trades with the key only in the header", async () => {
    const { client, fetchImpl, lastUrl } = setup();
    const trades = await client.getTokenTrades(MINT, { perPage: 500 });
    expect(trades).toHaveLength(5);
    expect(trades[0].attributes.kind).toBe("buy");
    expect(lastUrl().searchParams.get("per_page")).toBe("300");
    const [input, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(String(input)).not.toContain(TEST_API_KEY);
    expect((init.headers as Record<string, string>)["x-cg-pro-api-key"]).toBe(TEST_API_KEY);
  });

  it("fetches hourly token OHLCV in USD", async () => {
    const { client, lastUrl } = setup();
    const rows = await client.getTokenOhlcv(MINT, "hour", { limit: 72 });
    expect(lastUrl().pathname).toBe(`/api/v3${base}/ohlcv/hour`);
    expect(lastUrl().searchParams.get("limit")).toBe("72");
    expect(lastUrl().searchParams.get("currency")).toBe("usd");
    expect(rows[0]).toHaveLength(6);
  });

  it("passes the aggregate and rejects ones Coingecko does not support before calling out", async () => {
    const { client, fetchImpl, lastUrl } = setup();
    await client.getTokenOhlcv(MINT, "hour", { limit: 84, aggregate: 4 });
    expect(lastUrl().searchParams.get("aggregate")).toBe("4");
    expect(lastUrl().searchParams.get("limit")).toBe("84");
    const calls = fetchImpl.mock.calls.length;
    await expect(client.getTokenOhlcv(MINT, "minute", { aggregate: 4 })).rejects.toThrow(/aggregate/);
    await expect(client.getTokenOhlcv(MINT, "day", { aggregate: 5 })).rejects.toThrow(/aggregate/);
    expect(fetchImpl.mock.calls.length).toBe(calls);
  });

  it("fetches top holders and the holders chart", async () => {
    const { client, lastUrl } = setup();
    const top = await client.getTokenTopHolders(MINT, 99);
    expect(lastUrl().searchParams.get("holders")).toBe("40");
    expect(top.holders).toHaveLength(10);
    expect(top.holders[9].label).toBe("LP");
    const chart = await client.getTokenHoldersChart(MINT);
    expect(lastUrl().searchParams.get("days")).toBe("7");
    expect(chart.length).toBeGreaterThan(2);
    expect(client.callCount).toBe(2);
  });

  it("rejects addresses that are not Solana base58 before calling out", async () => {
    const { client, fetchImpl } = setup();
    await expect(client.getTokenTrades("../../simple/price")).rejects.toThrow(/Invalid Solana/);
    await expect(client.getTokenTopHolders("0xdac17f958d2ee523a2206206994597c13d831ec7")).rejects.toThrow();
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("surfaces a plan restriction as an HTTP status", async () => {
    const fetchImpl = vi.fn(async () => new Response(JSON.stringify({ error: "plan" }), { status: 403 }));
    const client = createOnchainClient({ apiKey: TEST_API_KEY, fetchImpl, minIntervalMs: 0 });
    await expect(client.getTokenHoldersChart(MINT)).rejects.toMatchObject({ status: 403 });
  });
});
