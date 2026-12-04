import { describe, expect, it } from "vitest";
import { clientIp, createIpRateLimiter } from "./rate-limit";

describe("createIpRateLimiter", () => {
  it("allows a burst up to capacity, then refills continuously per key", () => {
    let t = 0;
    const limiter = createIpRateLimiter({ capacity: 5, refillPerMinute: 5, now: () => t });
    for (let i = 0; i < 5; i++) expect(limiter.take("a")).toBe(true);
    expect(limiter.take("a")).toBe(false);
    expect(limiter.take("b")).toBe(true);
    t = 11_999;
    expect(limiter.take("a")).toBe(false);
    t = 12_000;
    expect(limiter.take("a")).toBe(true);
    expect(limiter.take("a")).toBe(false);
    t = 10 * 60_000;
    for (let i = 0; i < 5; i++) expect(limiter.take("a")).toBe(true);
    expect(limiter.take("a")).toBe(false);
  });

  it("bounds memory by evicting refilled buckets, then the oldest", () => {
    let t = 0;
    const limiter = createIpRateLimiter({ capacity: 1, refillPerMinute: 1, maxKeys: 2, now: () => t });
    expect(limiter.take("a")).toBe(true);
    expect(limiter.take("b")).toBe(true);
    expect(limiter.take("c")).toBe(true);
    expect(limiter.take("c")).toBe(false);
    t = 1;
    expect(limiter.take("a")).toBe(true);
  });

  it("rejects invalid configuration", () => {
    expect(() => createIpRateLimiter({ capacity: 0, refillPerMinute: 1 })).toThrow(RangeError);
  });
});

describe("clientIp", () => {
  it("uses the first x-forwarded-for entry, then x-real-ip, then a shared bucket", () => {
    expect(clientIp(new Headers({ "x-forwarded-for": " 1.2.3.4 , 10.0.0.1", "x-real-ip": "5.6.7.8" }))).toBe("1.2.3.4");
    expect(clientIp(new Headers({ "x-real-ip": "5.6.7.8" }))).toBe("5.6.7.8");
    expect(clientIp(new Headers())).toBe("unknown");
    expect(clientIp(new Headers({ "x-forwarded-for": "x".repeat(500) }))).toHaveLength(64);
  });
});
