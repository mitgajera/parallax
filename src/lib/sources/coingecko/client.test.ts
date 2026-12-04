import { describe, expect, it, vi } from "vitest";
import { createCoinGeckoClient } from "./client";
import { marketChartToSeries } from "./chart";
import { routedFetch, TEST_API_KEY } from "./test-utils";

const routes = {
  "/rwas/issuers/list": "issuers-list.json",
  "/rwas/issuers/xstocks-ecosystem": "issuer-xstocks-ecosystem.json",
  "/rwas/list?asset_type=commodity": "rwas-list-commodity.json",
  "/rwas/nvidia": "rwa-nvidia.json",
  "/rwas/nvidia/tickers": "rwa-nvidia-tickers.json",
  "/rwas/nvidia/market_chart": "rwa-nvidia-market-chart.json",
  "/exchange_rates": "exchange-rates.json",
  "/simple/price": "simple-price.json",
};

function setup() {
  const fetchImpl = routedFetch(routes);
  const client = createCoinGeckoClient({ apiKey: TEST_API_KEY, fetchImpl, minIntervalMs: 0, sleep: async () => {} });
  const lastUrl = () => new URL(String(fetchImpl.mock.calls.at(-1)![0]));
  return { client, fetchImpl, lastUrl };
}

describe("createCoinGeckoClient", () => {
  it("requires an API key", () => {
    expect(() => createCoinGeckoClient({ apiKey: "" })).toThrow();
  });

  it("sends the key only as the pro header", async () => {
    const { client, fetchImpl } = setup();
    await client.listIssuers();
    const [input, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(String(input)).not.toContain(TEST_API_KEY);
    expect(String(input)).toBe("https://pro-api.coingecko.com/api/v3/rwas/issuers/list");
    expect((init.headers as Record<string, string>)["x-cg-pro-api-key"]).toBe(TEST_API_KEY);
  });

  it("lists RWAs and issuers", async () => {
    const { client, lastUrl } = setup();
    const commodities = await client.listRwas("commodity");
    expect(lastUrl().searchParams.get("asset_type")).toBe("commodity");
    expect(commodities.find((c) => c.id === "gold")).toEqual({ id: "gold", symbol: "xau", name: "Gold", asset_type: "commodity" });
    const issuers = await client.listIssuers();
    expect(issuers.map((i) => i.id)).toContain("xstocks-ecosystem");
    const xstocks = await client.getIssuer("xstocks-ecosystem");
    expect(xstocks.tokens.find((t) => t.id === "nvidia-xstock")?.platforms.solana).toBe("Xsc9qvGR1efVDFGLrVsmkzv3qi45LTBjeUKSPmx9qEh");
    expect(client.callCount).toBe(3);
  });

  it("fetches an RWA with tokens and issuer details", async () => {
    const { client, lastUrl } = setup();
    const rwa = await client.getRwa("nvidia");
    expect(lastUrl().searchParams.get("tokens")).toBe("true");
    expect(lastUrl().searchParams.has("tokenized_market_data")).toBe(false);
    expect(rwa.tokens).toHaveLength(13);
    expect(rwa.tokens.filter((t) => t.platforms.solana).map((t) => t.issuer_details?.id).sort()).toEqual([
      "backpack-securities-ecosystem",
      "ondo-tokenized-assets",
      "xstocks-ecosystem",
    ]);
    await client.getRwa("nvidia", { marketData: true });
    expect(lastUrl().searchParams.get("tokenized_market_data")).toBe("true");
  });

  it("fetches a tickers page with depth", async () => {
    const { client, lastUrl } = setup();
    const tickers = await client.getRwaTickers("nvidia", { page: 2 });
    expect(lastUrl().searchParams.get("depth")).toBe("true");
    expect(lastUrl().searchParams.get("page")).toBe("2");
    expect(tickers.length).toBeGreaterThan(10);
    expect(tickers[0].converted_last.usd).toBeGreaterThan(0);
  });

  it("fetches the market chart and maps it to a sorted series", async () => {
    const { client, lastUrl } = setup();
    const chart = await client.getRwaMarketChart("nvidia", 1);
    expect(lastUrl().searchParams.get("interval")).toBe("hourly");
    expect(lastUrl().searchParams.get("days")).toBe("1");
    const series = marketChartToSeries(chart);
    expect(series).toHaveLength(6);
    expect(series[0]).toEqual({ t: 1796115600000, price: 152.75224646935155 });
    expect(series.every((p, i) => i === 0 || p.t > series[i - 1].t)).toBe(true);
  });

  it("drops null, non-positive and non-finite chart points", () => {
    expect(
      marketChartToSeries({
        tokenized_prices: [
          [3, 10],
          [1, null],
          [2, 0],
          [0, 5],
        ],
      }),
    ).toEqual([
      { t: 0, price: 5 },
      { t: 3, price: 10 },
    ]);
  });

  it("fetches exchange rates and simple prices", async () => {
    const { client, fetchImpl, lastUrl } = setup();
    const rates = await client.getExchangeRates();
    expect(rates.rates.xau.unit).toBe("XAU");
    const prices = await client.getSimplePrice(["usd-coin", "tether"]);
    expect(lastUrl().searchParams.get("ids")).toBe("usd-coin,tether");
    expect(lastUrl().searchParams.get("vs_currencies")).toBe("usd");
    expect(prices["usd-coin"].usd).toBeCloseTo(0.9996, 4);
    const calls = fetchImpl.mock.calls.length;
    await expect(client.getSimplePrice([])).resolves.toEqual({});
    expect(fetchImpl.mock.calls.length).toBe(calls);
  });

  it("encodes ids in paths", async () => {
    const { client, lastUrl } = setup();
    await expect(client.getRwa("../exchange_rates")).rejects.toThrow();
    expect(lastUrl().pathname).toBe("/api/v3/rwas/..%2Fexchange_rates");
  });

  it("rejects responses that do not match the schema without leaking the key", async () => {
    const fetchImpl = vi.fn(async () => new Response(JSON.stringify([{ id: 1 }]), { status: 200 }));
    const client = createCoinGeckoClient({ apiKey: TEST_API_KEY, fetchImpl, minIntervalMs: 0 });
    const error = await client.listIssuers().catch((e: Error) => e);
    expect(error).toBeInstanceOf(Error);
    expect((error as Error).message).not.toContain(TEST_API_KEY);
  });
});
