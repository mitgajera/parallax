import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createRateLimiter } from "./rate-limit";

describe("createRateLimiter", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("spaces task starts by at least the minimum interval", async () => {
    const limiter = createRateLimiter(1_000);
    const starts: number[] = [];
    const run = () => limiter.schedule(async () => starts.push(Date.now()));

    const all = Promise.all([run(), run(), run()]);
    await vi.runAllTimersAsync();
    await all;

    expect(starts[1] - starts[0]).toBeGreaterThanOrEqual(1_000);
    expect(starts[2] - starts[1]).toBeGreaterThanOrEqual(1_000);
  });

  it("runs immediately when idle", async () => {
    const limiter = createRateLimiter(1_000);
    const before = Date.now();
    await limiter.schedule(async () => undefined);
    vi.advanceTimersByTime(5_000);
    const startedAt = await limiter.schedule(async () => Date.now());
    expect(startedAt - before).toBe(5_000);
  });

  it("returns the task result and propagates errors", async () => {
    const limiter = createRateLimiter(10);
    await expect(limiter.schedule(async () => 42)).resolves.toBe(42);
    const failing = limiter.schedule(async () => {
      throw new Error("boom");
    });
    const assertion = expect(failing).rejects.toThrow("boom");
    await vi.runAllTimersAsync();
    await assertion;
  });
});
