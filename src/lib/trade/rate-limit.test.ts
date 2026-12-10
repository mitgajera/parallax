import { describe, expect, it } from "vitest";
import { clientIp, createIpRateLimiter, normalizeIp } from "./rate-limit";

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

  it("bounds memory by evicting the least recently used key", () => {
    let t = 0;
    const limiter = createIpRateLimiter({ capacity: 1, refillPerMinute: 1, maxKeys: 2, now: () => t });
    expect(limiter.take("a")).toBe(true);
    expect(limiter.take("b")).toBe(true);
    expect(limiter.take("a")).toBe(false);
    expect(limiter.take("c")).toBe(true);
    expect(limiter.take("a")).toBe(false);
    expect(limiter.take("c")).toBe(false);
    t = 1;
    expect(limiter.take("b")).toBe(true);
  });

  it("keeps eviction cost far from linear in the key table size", () => {
    const evictionTime = (maxKeys: number) => {
      const limiter = createIpRateLimiter({ capacity: 1, refillPerMinute: 1, maxKeys, now: () => 0 });
      for (let i = 0; i < maxKeys; i++) limiter.take(`seed-${i}`);
      const started = performance.now();
      for (let i = 0; i < 20_000; i++) limiter.take(`new-${i}`);
      return performance.now() - started;
    };
    const best = (maxKeys: number) => Math.min(evictionTime(maxKeys), evictionTime(maxKeys), evictionTime(maxKeys));
    evictionTime(2_000);
    const small = best(2_000);
    const large = best(64_000);
    expect(large).toBeLessThan(small * 16 + 20);
  });

  it("rejects invalid configuration", () => {
    expect(() => createIpRateLimiter({ capacity: 0, refillPerMinute: 1 })).toThrow(RangeError);
    expect(() => createIpRateLimiter({ capacity: 1, refillPerMinute: 1, maxKeys: 0 })).toThrow(RangeError);
  });
});

describe("normalizeIp", () => {
  it("keeps IPv4 and strips ports", () => {
    expect(normalizeIp("1.2.3.4")).toBe("1.2.3.4");
    expect(normalizeIp("1.2.3.4:5678")).toBe("1.2.3.4");
  });

  it("keys IPv6 by its /64 prefix in every notation", () => {
    const prefix = "2001:0db8:0001:0002::/64";
    expect(normalizeIp("2001:db8:1:2::1")).toBe(prefix);
    expect(normalizeIp("2001:DB8:1:2:ffff:ffff:ffff:ffff")).toBe(prefix);
    expect(normalizeIp("[2001:db8:1:2::abcd]:443")).toBe(prefix);
    expect(normalizeIp("2001:db8:1:2::1%eth0")).toBe(prefix);
    expect(normalizeIp("2001:db8:1:2:3:4:1.2.3.4")).toBe(prefix);
    expect(normalizeIp("::1")).toBe("0000:0000:0000:0000::/64");
    expect(normalizeIp("2001:db8:1:3::1")).not.toBe(prefix);
  });

  it("unwraps IPv4-mapped IPv6", () => {
    expect(normalizeIp("::ffff:1.2.3.4")).toBe("1.2.3.4");
    expect(normalizeIp("::ffff:0102:0304")).toBe("1.2.3.4");
  });

  it("rejects malformed values", () => {
    for (const bad of ["", "x".repeat(500), "1.2.3", "256.1.1.1", "1::2::3", "1:2:3:4:5:6:7:8:9", "1:2:3:4:5:6:7", "g::1", "::ffff:1.2.3.999"]) {
      expect(normalizeIp(bad), bad).toBeNull();
    }
  });
});

describe("clientIp", () => {
  it("prefers x-vercel-forwarded-for, then the first x-forwarded-for entry, then x-real-ip", () => {
    expect(clientIp(new Headers({ "x-vercel-forwarded-for": "9.9.9.9", "x-forwarded-for": "1.2.3.4", "x-real-ip": "5.6.7.8" }))).toBe("9.9.9.9");
    expect(clientIp(new Headers({ "x-forwarded-for": " 1.2.3.4 , 10.0.0.1", "x-real-ip": "5.6.7.8" }))).toBe("1.2.3.4");
    expect(clientIp(new Headers({ "x-real-ip": "5.6.7.8" }))).toBe("5.6.7.8");
    expect(clientIp(new Headers())).toBe("unknown");
  });

  it("puts unparseable values in one shared bucket", () => {
    expect(clientIp(new Headers({ "x-forwarded-for": "x".repeat(500) }))).toBe("invalid");
    expect(clientIp(new Headers({ "x-forwarded-for": "garbage-1" }))).toBe("invalid");
  });

  it("limits a client rotating addresses inside one IPv6 /64", () => {
    const limiter = createIpRateLimiter({ capacity: 5, refillPerMinute: 5 });
    let allowed = 0;
    for (let i = 0; i < 100; i++) {
      if (limiter.take(clientIp(new Headers({ "x-forwarded-for": `2001:db8::${i.toString(16)}` })))) allowed++;
    }
    expect(allowed).toBe(5);
  });
});
