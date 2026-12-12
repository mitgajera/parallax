import { beforeEach, describe, expect, it, vi } from "vitest";
import registry from "@/data/registry.json";

const getPrices = vi.fn();
const shared = vi.fn();
vi.mock("@/lib/sources/jupiter/client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/sources/jupiter/client")>()),
  jupiterClient: shared,
  createJupiterClient: () => ({ getPrices }),
}));
vi.mock("@/lib/env", () => ({ serverEnv: () => ({}) }));
vi.mock("@/lib/db/client", () => ({ sql: () => ({}) }));
vi.mock("@/lib/live-prices/server", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/live-prices/server")>()),
  loadLiveContext: async () => ({ holidays: [], priceChanges: {}, references: new Map(), lastSeen: new Map() }),
}));

const { GET } = await import("./route");

const MINTS = registry.flatMap((asset) => asset.tokens.map((token) => token.mint));
const [A, B] = MINTS;
let ip = 0;

function call(query: string, address = `10.2.0.${++ip}`) {
  return GET(new Request(`http://x/api/live-prices${query}`, { headers: { "x-forwarded-for": address } }));
}

function priced(mints: string[], now: number) {
  return new Map(
    mints.map((mint) => [
      mint,
      { token: { mint, pricePerShareUsd: 10, multiplier: null, decimals: 8, liquidityUsd: 1, observedAt: now, source: "jupiter" }, stockReference: null },
    ]),
  );
}

describe("GET /api/live-prices", () => {
  beforeEach(() => {
    getPrices.mockReset();
    getPrices.mockImplementation(async (mints: string[], now: number) => priced(mints, now));
  });

  it("returns live prices for registry mints without caching the response", async () => {
    const response = await call(`?mints=${A},${B},${A}`);
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    const body = await response.json();
    expect(typeof body.at).toBe("number");
    expect(Object.keys(body.prices).sort()).toEqual([A, B].sort());
    expect(body.prices[A].perShare).toBe(10);
    expect(body.prices[A]).toHaveProperty("gapPct");
    expect(body.prices[A]).toHaveProperty("tradable");
    expect(body.prices[A]).toHaveProperty("driftReason");
  });

  it("serves repeated requests from the shared cache", async () => {
    await Promise.all([call(`?mints=${MINTS[2]}`), call(`?mints=${MINTS[2]}`)]);
    await call(`?mints=${MINTS[2]}`);
    expect(getPrices).toHaveBeenCalledTimes(1);
  });

  it("rejects mints outside the verified registry and malformed input", async () => {
    expect((await call("?mints=So11111111111111111111111111111111111111112")).status).toBe(400);
    expect((await call(`?mints=${A},not-a-mint`)).status).toBe(400);
    expect((await call("")).status).toBe(400);
    expect((await call("?mints=,,")).status).toBe(400);
    expect((await call(`?mints=${MINTS.slice(0, 101).join(",")}`)).status).toBe(400);
    expect((await call(`?mints=${"1".repeat(5000)}`)).status).toBe(400);
    expect(getPrices).not.toHaveBeenCalled();
  });

  it("accepts the maximum of 100 mints", async () => {
    expect((await call(`?mints=${MINTS.slice(10, 110).join(",")}`)).status).toBe(200);
  });

  it("answers 503 when the price source fails", async () => {
    getPrices.mockRejectedValueOnce(new Error("upstream down"));
    const response = await call(`?mints=${MINTS[200]}`);
    expect(response.status).toBe(503);
    expect(response.headers.get("cache-control")).toBe("no-store");
  });

  it("never uses the recorder's shared Jupiter client", () => {
    expect(shared).not.toHaveBeenCalled();
  });

  it("caps uncached upstream calls globally across IPs and degrades to nulls", async () => {
    const calls = getPrices.mock.calls.length;
    const statuses: number[] = [];
    let nulls = 0;
    for (let i = 0; i < 30; i++) {
      const mint = MINTS[400 + i];
      const response = await call(`?mints=${mint}`, `10.3.${i}.1`);
      statuses.push(response.status);
      if ((await response.json()).prices[mint].perShare === null) nulls++;
    }
    expect(statuses.every((status) => status === 200)).toBe(true);
    expect(getPrices.mock.calls.length - calls).toBeLessThanOrEqual(24);
    expect(nulls).toBeGreaterThan(0);
  });

  it("rate limits per IP", async () => {
    const statuses = [];
    for (let i = 0; i < 31; i++) statuses.push((await call(`?mints=${MINTS[300]}`, "10.9.9.9")).status);
    expect(statuses.slice(0, 30).every((status) => status === 200)).toBe(true);
    expect(statuses[30]).toBe(429);
  });
});
