export interface RateLimiter {
  schedule<T>(task: () => Promise<T>): Promise<T>;
}

export function createRateLimiter(minIntervalMs: number, now: () => number = Date.now): RateLimiter {
  let nextSlot = 0;
  return {
    async schedule<T>(task: () => Promise<T>): Promise<T> {
      const start = Math.max(now(), nextSlot);
      nextSlot = start + minIntervalMs;
      const wait = start - now();
      if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait));
      return task();
    },
  };
}
