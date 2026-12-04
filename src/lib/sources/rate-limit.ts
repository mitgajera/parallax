export interface RateLimiter {
  schedule<T>(task: () => Promise<T>): Promise<T>;
}

export interface RateLimiterBounds {
  maxQueue?: number;
  maxWaitMs?: number;
}

export class QueueFullError extends Error {
  constructor() {
    super("Upstream request queue is full");
    this.name = "QueueFullError";
  }
}

export function createRateLimiter(minIntervalMs: number, now: () => number = Date.now, bounds: RateLimiterBounds = {}): RateLimiter {
  const { maxQueue = Infinity, maxWaitMs = Infinity } = bounds;
  let nextSlot = 0;
  let waiting = 0;
  return {
    async schedule<T>(task: () => Promise<T>): Promise<T> {
      const at = now();
      const start = Math.max(at, nextSlot);
      const wait = start - at;
      if (wait > 0 && (waiting >= maxQueue || wait > maxWaitMs)) throw new QueueFullError();
      nextSlot = start + minIntervalMs;
      if (wait > 0) {
        waiting++;
        try {
          await new Promise((resolve) => setTimeout(resolve, wait));
        } finally {
          waiting--;
        }
      }
      return task();
    },
  };
}
