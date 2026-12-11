import { describe, expect, it, vi } from "vitest";
import type { Asset } from "@/lib/domain/types";
import { HttpError } from "@/lib/sources/http";
import { QueueFullError } from "@/lib/sources/rate-limit";
import { createIpRateLimiter } from "@/lib/trade/rate-limit";
import { indexRegistry } from "./model";
import { handleHoldings, MAX_LOOKUP_MINTS, type HoldingsDeps } from "./server";

const NOW = Date.parse("2026-12-09T15:00:00Z");
const OWNER = "9WzDXwBbmkg8ZTbNMqUxvQRAyrZzDsGYdLVL9zYtAWWM";
const NVDAX = "Xsc9qvGR1efVDFGLrVsmkzv3qi45LTBjeUKSPmx9qEh";
const FAKE = "CcbcfCwriT3xXuVi6y71t8e6fKt7trshEYqwH6Cmpump";

const registry: Asset[] = [
  {
    rwaId: "nvidia",
    name: "Nvidia",
    ticker: "NVDA",
    assetClass: "stock",
    referenceSymbol: "NVDA",
    tokens: [{ coinId: "nvidia-xstock", symbol: "NVDAX", issuerId: "x", issuerName: "xStocks", mint: NVDAX }],
  },
];

function deps(overrides: Partial<HoldingsDeps> = {}): HoldingsDeps {
  return {
    jupiter: {
      getHoldings: vi.fn(async () =>
        new Map([
          [NVDAX, { mint: NVDAX, amountRaw: 200_000_000n, decimals: 8 }],
          [FAKE, { mint: FAKE, amountRaw: 3_000_000n, decimals: 6 }],
        ]),
      ),
      getTokenInfo: vi.fn(async () => new Map([[FAKE, { mint: FAKE, symbol: "NVDAx", name: "NVIDIA xStock.", isVerified: false }]])),
    },
    index: indexRegistry(registry),
    latestSnapshots: vi.fn(async () =>
      new Map([[NVDAX, { mint: NVDAX, tokenPriceUsd: 150, multiplier: null, gapPct: 0, verdict: "premium" as const, driftReason: null, observedAt: NOW - 1000 }]]),
    ),
    limiter: createIpRateLimiter({ capacity: 100, refillPerMinute: 100 }),
    now: () => NOW,
    ...overrides,
  };
}

function post(body: unknown, headers: Record<string, string> = {}): Request {
  return new Request("http://localhost/api/holdings", {
    method: "POST",
    headers: { "content-type": "application/json", "x-forwarded-for": "1.2.3.4", ...headers },
    body: JSON.stringify(body),
  });
}

describe("handleHoldings", () => {
  it("returns verified positions and impostors for a wallet", async () => {
    const d = deps();
    const response = await handleHoldings(post({ owner: OWNER }), d);
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    const body = await response.json();
    expect(body).toMatchObject({ owner: OWNER, impostorCheck: "complete", observedAt: NOW });
    expect(body.positions).toMatchObject([{ mint: NVDAX, shares: 2, valueUsd: 300 }]);
    expect(body.impostors).toMatchObject([{ mint: FAKE, amount: 3, lookalikeOf: [{ mint: NVDAX }] }]);
    expect(d.jupiter.getTokenInfo).toHaveBeenCalledWith([FAKE]);
    expect(d.latestSnapshots).toHaveBeenCalledWith([NVDAX], NOW);
  });

  it("rejects invalid owners and bodies without calling upstream", async () => {
    const d = deps();
    for (const body of [{}, { owner: "not-a-wallet" }, { owner: OWNER, extra: 1 }, { owner: "Xsc9qvGR1efVDFGLrVsmkzv3qi45LTBjeUKSPmx9qEh0" }]) {
      expect((await handleHoldings(post(body), d)).status).toBe(400);
    }
    const wrongType = new Request("http://localhost/api/holdings", { method: "POST", headers: { "content-type": "text/plain" }, body: "{}" });
    expect((await handleHoldings(wrongType, d)).status).toBe(415);
    expect(d.jupiter.getHoldings).not.toHaveBeenCalled();
  });

  it("rate limits per client", async () => {
    const d = deps({ limiter: createIpRateLimiter({ capacity: 1, refillPerMinute: 1, now: () => 0 }) });
    expect((await handleHoldings(post({ owner: OWNER }), d)).status).toBe(200);
    expect((await handleHoldings(post({ owner: OWNER }), d)).status).toBe(429);
  });

  it("maps upstream failures without leaking details", async () => {
    const busy = deps({ jupiter: { getHoldings: vi.fn(async () => Promise.reject(new QueueFullError())), getTokenInfo: vi.fn() } });
    expect((await handleHoldings(post({ owner: OWNER }), busy)).status).toBe(429);
    const down = deps({ jupiter: { getHoldings: vi.fn(async () => Promise.reject(new HttpError(500, "/ultra/v1/holdings", "secret upstream body"))), getTokenInfo: vi.fn() } });
    const response = await handleHoldings(post({ owner: OWNER }), down);
    expect(response.status).toBe(502);
    expect(JSON.stringify(await response.json())).not.toContain("secret");
  });

  it("still returns positions when the impostor lookup fails, and says so", async () => {
    const d = deps();
    d.jupiter.getTokenInfo = vi.fn(async () => Promise.reject(new Error("down")));
    const body = await (await handleHoldings(post({ owner: OWNER }), d)).json();
    expect(body.impostorCheck).toBe("unavailable");
    expect(body.positions).toHaveLength(1);
    expect(body.impostors).toEqual([]);
  });

  it("fails closed when prices cannot be read", async () => {
    const d = deps({ latestSnapshots: vi.fn(async () => Promise.reject(new Error("db down"))) });
    expect((await handleHoldings(post({ owner: OWNER }), d)).status).toBe(503);
  });

  it("caps the impostor lookup and reports a partial check", async () => {
    const many = new Map(
      Array.from({ length: MAX_LOOKUP_MINTS + 5 }, (_, i) => {
        const mint = `${"A".repeat(40)}${String(i).padStart(4, "x").replace(/0/g, "z")}`;
        return [mint, { mint, amountRaw: 1n, decimals: 0 }] as const;
      }),
    );
    const d = deps({ jupiter: { getHoldings: vi.fn(async () => many), getTokenInfo: vi.fn(async () => new Map()) } });
    const body = await (await handleHoldings(post({ owner: OWNER }), d)).json();
    expect(body.impostorCheck).toBe("partial");
    expect((d.jupiter.getTokenInfo as ReturnType<typeof vi.fn>).mock.calls[0][0]).toHaveLength(MAX_LOOKUP_MINTS);
  });
});

describe("handleHoldings marks", () => {
  const OTHER = "So11111111111111111111111111111111111111112";

  it("prices requested verified mints and drops unverified ones", async () => {
    const d = deps({ jupiter: { getHoldings: vi.fn(async () => new Map()), getTokenInfo: vi.fn() } });
    const body = await (await handleHoldings(post({ owner: OWNER, marks: [NVDAX, NVDAX, OTHER] }), d)).json();
    expect(d.latestSnapshots).toHaveBeenCalledWith([NVDAX], NOW);
    expect(body.marks).toEqual([
      { mint: NVDAX, rwaId: "nvidia", ticker: "NVDA", tokenSymbol: "NVDAX", pricePerShareUsd: 150, gapPct: 0, verdict: "premium", observedAt: NOW - 1000 },
    ]);
  });

  it("does not query a held mint twice", async () => {
    const d = deps();
    await handleHoldings(post({ owner: OWNER, marks: [NVDAX] }), d);
    expect(d.latestSnapshots).toHaveBeenCalledWith([NVDAX], NOW);
  });

  it("rejects malformed or oversized mark lists", async () => {
    const d = deps();
    expect((await handleHoldings(post({ owner: OWNER, marks: ["bad mint!"] }), d)).status).toBe(400);
    expect((await handleHoldings(post({ owner: OWNER, marks: Array.from({ length: 65 }, () => NVDAX) }), d)).status).toBe(400);
    expect(d.jupiter.getHoldings).not.toHaveBeenCalled();
  });
});
