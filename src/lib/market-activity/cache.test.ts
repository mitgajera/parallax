import { describe, expect, it, vi } from "vitest";
import { createTtlCache } from "./cache";

describe("createTtlCache", () => {
  it("shares one load within the TTL and reloads after it", async () => {
    let now = 0;
    const cache = createTtlCache<number>(1000, 10, () => now);
    const load = vi.fn(async () => now);
    expect(await Promise.all([cache.get("a", load), cache.get("a", load)])).toEqual([0, 0]);
    now = 999;
    expect(await cache.get("a", load)).toBe(0);
    now = 1000;
    expect(await cache.get("a", load)).toBe(1000);
    expect(load).toHaveBeenCalledTimes(2);
  });

  it("drops failed loads so the next call retries", async () => {
    const cache = createTtlCache<number>(1000, 10, () => 0);
    await expect(cache.get("a", () => Promise.reject(new Error("x")))).rejects.toThrow();
    await Promise.resolve();
    expect(await cache.get("a", async () => 7)).toBe(7);
  });

  it("evicts the oldest key past the limit", async () => {
    const cache = createTtlCache<string>(1000, 2, () => 0);
    await cache.get("a", async () => "a1");
    await cache.get("b", async () => "b1");
    await cache.get("c", async () => "c1");
    expect(await cache.get("a", async () => "a2")).toBe("a2");
    expect(await cache.get("c", async () => "c2")).toBe("c1");
  });
});
