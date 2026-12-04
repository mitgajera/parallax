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
  if (!(capacity > 0) || !(refillPerMinute > 0) || !(maxKeys > 0)) throw new RangeError("Rate limit capacity, refill and key limit must be positive");
  const perMs = refillPerMinute / 60_000;
  const buckets = new Map<string, { tokens: number; at: number }>();

  return {
    take(key: string): boolean {
      const at = now();
      let bucket = buckets.get(key);
      if (bucket) {
        bucket.tokens = Math.min(capacity, bucket.tokens + Math.max(0, at - bucket.at) * perMs);
        bucket.at = at;
        buckets.delete(key);
      } else {
        if (buckets.size >= maxKeys) buckets.delete(buckets.keys().next().value!);
        bucket = { tokens: capacity, at };
      }
      buckets.set(key, bucket);
      if (bucket.tokens < 1) return false;
      bucket.tokens -= 1;
      return true;
    },
  };
}

const IPV4 = /^(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)(\.(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)){3}$/;
const HEXTET = /^[0-9a-f]{1,4}$/;

function ipv6Hextets(address: string): string[] | null {
  let text = address.toLowerCase().replace(/%.*$/, "");
  let tail: string[] = [];
  const lastColon = text.lastIndexOf(":");
  const last = text.slice(lastColon + 1);
  if (last.includes(".")) {
    if (!IPV4.test(last)) return null;
    const [a, b, c, d] = last.split(".").map(Number);
    tail = [((a << 8) | b).toString(16), ((c << 8) | d).toString(16)];
    text = text.slice(0, lastColon + 1);
    if (!text.endsWith("::")) text = text.slice(0, -1);
  }
  const halves = text.split("::");
  if (halves.length > 2) return null;
  const split = (part: string) => (part === "" ? [] : part.split(":"));
  let left = split(halves[0]);
  let right = halves.length === 2 ? split(halves[1]) : [];
  if (halves.length === 1) left = [...left, ...tail];
  else right = [...right, ...tail];
  const missing = 8 - left.length - right.length;
  if (halves.length === 1 ? missing !== 0 : missing < 1) return null;
  const all = [...left, ...Array<string>(halves.length === 2 ? missing : 0).fill("0"), ...right];
  return all.every((group) => HEXTET.test(group)) ? all.map((group) => group.padStart(4, "0")) : null;
}

export function normalizeIp(raw: string): string | null {
  let value = raw.trim();
  const bracketed = /^\[([^\]]+)\](?::\d+)?$/.exec(value);
  if (bracketed) value = bracketed[1];
  else if (/^[\d.]+:\d+$/.test(value)) value = value.slice(0, value.lastIndexOf(":"));
  if (IPV4.test(value)) return value;
  if (!value.includes(":") || value.length > 64) return null;
  const hextets = ipv6Hextets(value);
  if (!hextets) return null;
  if (hextets.slice(0, 5).every((group) => group === "0000") && hextets[5] === "ffff") {
    const a = parseInt(hextets[6], 16);
    const b = parseInt(hextets[7], 16);
    return `${a >> 8}.${a & 255}.${b >> 8}.${b & 255}`;
  }
  return `${hextets.slice(0, 4).join(":")}::/64`;
}

const IP_HEADERS = ["x-vercel-forwarded-for", "x-forwarded-for", "x-real-ip"] as const;

export function clientIp(headers: Headers): string {
  for (const name of IP_HEADERS) {
    const first = headers.get(name)?.split(",")[0]?.trim();
    if (first) return normalizeIp(first) ?? "invalid";
  }
  return "unknown";
}
