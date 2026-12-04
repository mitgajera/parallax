import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createRateLimiter, QueueFullError } from "./rate-limit";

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

describe("createRateLimiter bounds", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("fails fast once the queue is full instead of growing", async () => {
    const limiter = createRateLimiter(1_000, Date.now, { maxQueue: 2 });
    const done = [0, 1, 2].map(() => limiter.schedule(async () => Date.now()));
    await expect(limiter.schedule(async () => 0)).rejects.toBeInstanceOf(QueueFullError);
    await vi.runAllTimersAsync();
    const starts = await Promise.all(done);
    expect(starts[2] - starts[0]).toBe(2_000);
  });

  it("fails fast when the wait would exceed the limit", async () => {
    const limiter = createRateLimiter(1_000, Date.now, { maxWaitMs: 1_500 });
    const first = limiter.schedule(async () => 1);
    const second = limiter.schedule(async () => 2);
    await expect(limiter.schedule(async () => 3)).rejects.toBeInstanceOf(QueueFullError);
    await vi.runAllTimersAsync();
    await expect(Promise.all([first, second])).resolves.toEqual([1, 2]);
  });

  it("accepts new work after the queue drains", async () => {
    const limiter = createRateLimiter(1_000, Date.now, { maxQueue: 1 });
    const queued = [limiter.schedule(async () => 1), limiter.schedule(async () => 2)];
    await expect(limiter.schedule(async () => 3)).rejects.toBeInstanceOf(QueueFullError);
    await vi.runAllTimersAsync();
    await Promise.all(queued);
    vi.advanceTimersByTime(5_000);
    await expect(limiter.schedule(async () => 4)).resolves.toBe(4);
  });
});
