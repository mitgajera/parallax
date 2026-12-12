import { describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { HeliusError } from "./http";
import { createHeliusRpc, HeliusBudgetError, HeliusRpcError } from "./rpc";

const KEY = "test-key-0000-0000-0000";
const ok = (result: unknown) => Response.json({ jsonrpc: "2.0", id: 1, result });
const noSleep = vi.fn(async () => undefined);

describe("helius bounded rpc", () => {
  it("retries on 429 with exponential backoff, then succeeds", async () => {
    let n = 0;
    const fetchImpl = vi.fn(async () => (++n <= 2 ? new Response("slow down", { status: 429 }) : ok(7)));
    const sleep = vi.fn(async () => undefined);
    const rpc = createHeliusRpc({ apiKey: KEY, fetchImpl, sleep, backoffMs: 100 });
    expect(await rpc.call("getSlot", [], z.number())).toBe(7);
    expect(sleep.mock.calls).toEqual([[100], [200]]);
    expect(rpc.stats()).toMatchObject({ calls: 3, retries: 2, failures: 0, byMethod: { getSlot: 3 } });
  });

  it("gives up after the retry limit and does not retry other HTTP errors", async () => {
    const limited = createHeliusRpc({ apiKey: KEY, fetchImpl: vi.fn(async () => new Response("", { status: 429 })), sleep: noSleep, maxRetries: 2 });
    await expect(limited.call("getSlot", [], z.number())).rejects.toMatchObject({ name: "HeliusError", status: 429 });
    expect(limited.stats().calls).toBe(3);
    const broken = vi.fn(async () => new Response("", { status: 500 }));
    await expect(createHeliusRpc({ apiKey: KEY, fetchImpl: broken, sleep: noSleep }).call("getSlot", [], z.number())).rejects.toBeInstanceOf(HeliusError);
    expect(broken).toHaveBeenCalledTimes(1);
  });

  it("enforces the per-run call cap, retries included", async () => {
    const rpc = createHeliusRpc({ apiKey: KEY, fetchImpl: vi.fn(async () => ok(1)), maxCalls: 2 });
    await rpc.call("a", [], z.number());
    await rpc.call("b", [], z.number());
    await expect(rpc.call("c", [], z.number())).rejects.toBeInstanceOf(HeliusBudgetError);
  });

  it("limits concurrent requests", async () => {
    let active = 0;
    let peak = 0;
    const fetchImpl = vi.fn(async () => {
      peak = Math.max(peak, ++active);
      await new Promise((resolve) => setTimeout(resolve, 5));
      active--;
      return ok(1);
    });
    const rpc = createHeliusRpc({ apiKey: KEY, fetchImpl, concurrency: 3 });
    await Promise.all(Array.from({ length: 12 }, () => rpc.call("getSlot", [], z.number())));
    expect(peak).toBe(3);
    expect(fetchImpl).toHaveBeenCalledTimes(12);
  });

  it("validates results and surfaces RPC errors without the key", async () => {
    const bad = createHeliusRpc({ apiKey: KEY, fetchImpl: vi.fn(async () => ok("seven")) });
    await expect(bad.call("getSlot", [], z.number())).rejects.toThrow(/unexpected shape/);
    const failing = createHeliusRpc({ apiKey: KEY, fetchImpl: vi.fn(async () => Response.json({ error: { code: -32601, message: KEY } })) });
    const error = await failing.call("getSlot", [], z.number()).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(HeliusRpcError);
    expect(error).toMatchObject({ code: -32601 });
    expect(String((error as Error).message)).not.toContain(KEY);
  });
});
