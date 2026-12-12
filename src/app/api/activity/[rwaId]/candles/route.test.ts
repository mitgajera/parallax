import { beforeEach, describe, expect, it, vi } from "vitest";
import type { CandleSection } from "@/lib/market-activity/types";

const getCandles = vi.fn();
vi.mock("@/lib/market-activity/server", () => ({ getCandles, REGISTRY_RWA_IDS: new Set(["nvidia"]) }));

const { GET } = await import("./route");

const call = (rwaId: string, interval = "1h", ip = "1.1.1.1") =>
  GET(new Request(`http://x/api/activity/${rwaId}/candles?interval=${interval}`, { headers: { "x-forwarded-for": ip } }), { params: Promise.resolve({ rwaId }) });

const ok: CandleSection = {
  status: "ok",
  interval: "1h",
  token: { mint: "m", symbol: "S", issuerName: "I" },
  unit: "share",
  candles: [],
  perShareFrom: null,
  reference: [],
  referenceLabel: null,
};

describe("GET /api/activity/[rwaId]/candles", () => {
  beforeEach(() => getCandles.mockReset());

  it("caches ok sections publicly for about half the interval TTL", async () => {
    getCandles.mockResolvedValue({ asOf: 1, candles: ok });
    const res = await call("nvidia", "1h", "10.0.0.1");
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toContain("max-age=150");
  });

  it("never lets a shared cache keep an unavailable section", async () => {
    getCandles.mockResolvedValue({ asOf: 1, candles: { status: "unavailable" } });
    const res = await call("nvidia", "1h", "10.0.0.2");
    expect(res.headers.get("cache-control")).toBe("no-store");
  });

  it("rejects unknown assets and intervals before loading", async () => {
    expect((await call("lookalike", "1h", "10.0.0.3")).status).toBe(404);
    expect((await call("nvidia", "2m", "10.0.0.4")).status).toBe(400);
    expect(getCandles).not.toHaveBeenCalled();
  });
});
