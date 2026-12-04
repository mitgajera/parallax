export interface IpRateLimiter {
  take(key: string): boolean;
}

export interface IpRateLimiterOptions {
  capacity: number;
  refillPerMinute: number;
  maxKeys?: number;
  now?: () => number;
}

export function createIpRateLimiter(options: IpRateLimiterOptions): IpRateLimiter {
  const { capacity, refillPerMinute, maxKeys = 10_000, now = Date.now } = options;
  if (!(capacity > 0) || !(refillPerMinute > 0)) throw new RangeError("Rate limit capacity and refill must be positive");
  const perMs = refillPerMinute / 60_000;
  const buckets = new Map<string, { tokens: number; at: number }>();

  function evictFull(at: number): void {
    for (const [key, bucket] of buckets) {
      if (bucket.tokens + (at - bucket.at) * perMs >= capacity) buckets.delete(key);
    }
    while (buckets.size >= maxKeys) buckets.delete(buckets.keys().next().value!);
  }

  return {
    take(key: string): boolean {
      const at = now();
      let bucket = buckets.get(key);
      if (!bucket) {
        if (buckets.size >= maxKeys) evictFull(at);
        bucket = { tokens: capacity, at };
      } else {
        bucket.tokens = Math.min(capacity, bucket.tokens + Math.max(0, at - bucket.at) * perMs);
        bucket.at = at;
        buckets.delete(key);
      }
      buckets.set(key, bucket);
      if (bucket.tokens < 1) return false;
      bucket.tokens -= 1;
      return true;
    },
  };
}

export function clientIp(headers: Headers): string {
  const forwarded = headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  if (forwarded) return forwarded.slice(0, 64);
  const real = headers.get("x-real-ip")?.trim();
  if (real) return real.slice(0, 64);
  return "unknown";
}
