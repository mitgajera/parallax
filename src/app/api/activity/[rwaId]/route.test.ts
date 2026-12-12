import { describe, expect, it, vi } from "vitest";

const getActivity = vi.fn();
vi.mock("@/lib/market-activity/server", () => ({ getActivity, REGISTRY_RWA_IDS: new Set(["nvidia"]) }));

const { GET } = await import("./route");

const call = (ip: string) => GET(new Request("http://x/api/activity/nvidia", { headers: { "x-forwarded-for": ip } }), { params: Promise.resolve({ rwaId: "nvidia" }) });
const tape = { status: "ok", at: 1, trades: [], tokens: [] };

describe("GET /api/activity/[rwaId]", () => {
  it("caches briefly when the tape is ok", async () => {
    getActivity.mockResolvedValueOnce({ asOf: 1, tape, holders: { status: "unsupported" } });
    expect((await call("10.1.0.1")).headers.get("cache-control")).toContain("s-maxage=10");
  });

  it("sends no-store when the tape or holders are unavailable", async () => {
    getActivity.mockResolvedValueOnce({ asOf: 1, tape: { status: "unavailable" }, holders: { status: "unsupported" } });
    expect((await call("10.1.0.2")).headers.get("cache-control")).toBe("no-store");
    getActivity.mockResolvedValueOnce({ asOf: 1, tape, holders: { status: "unavailable" } });
    expect((await call("10.1.0.3")).headers.get("cache-control")).toBe("no-store");
  });
});
