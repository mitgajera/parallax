import { describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { fetchJson, HttpError } from "./http";

const schema = z.object({ price: z.number() });
const noSleep = vi.fn(async () => {});

function respond(status: number, body: unknown, headers: Record<string, string> = {}) {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", ...headers } });
}

describe("fetchJson", () => {
  it("returns parsed data on success", async () => {
    const fetchImpl = vi.fn(async () => respond(200, { price: 153.4 }));
    await expect(fetchJson("https://api.example.com/q", { schema, fetchImpl, sleep: noSleep })).resolves.toEqual({ price: 153.4 });
  });

  it("retries 429 and 5xx responses, honouring retry-after", async () => {
    const sleep = vi.fn(async () => {});
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce(respond(429, {}, { "retry-after": "2" }))
      .mockResolvedValueOnce(respond(503, {}))
      .mockResolvedValueOnce(respond(200, { price: 1 }));
    await expect(fetchJson("https://api.example.com/q", { schema, fetchImpl, sleep })).resolves.toEqual({ price: 1 });
    expect(fetchImpl).toHaveBeenCalledTimes(3);
    expect(sleep).toHaveBeenNthCalledWith(1, 2000);
    expect(sleep).toHaveBeenNthCalledWith(2, 1000);
  });

  it("throws after exhausting retries", async () => {
    const fetchImpl = vi.fn(async () => respond(500, {}));
    await expect(fetchJson("https://api.example.com/q", { schema, fetchImpl, sleep: noSleep, retries: 1 })).rejects.toMatchObject({ status: 500 });
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  it("does not retry client errors", async () => {
    const fetchImpl = vi.fn(async () => respond(403, { error: "nope" }));
    await expect(fetchJson("https://api.example.com/q", { schema, fetchImpl, sleep: noSleep })).rejects.toBeInstanceOf(HttpError);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it("rejects responses that do not match the schema", async () => {
    const fetchImpl = vi.fn(async () => respond(200, { price: "high" }));
    await expect(fetchJson("https://api.example.com/q", { schema, fetchImpl, sleep: noSleep })).rejects.toThrow(/Unexpected response shape/);
  });

  it("never includes query strings or headers in error messages", async () => {
    const fetchImpl = vi.fn(async () => respond(401, {}));
    const error = await fetchJson("https://api.example.com/q?token=SECRET", {
      schema,
      fetchImpl,
      sleep: noSleep,
      headers: { "x-api-key": "SECRET" },
    }).then(
      () => null,
      (caught: unknown) => caught as HttpError,
    );
    if (!error) throw new Error("expected fetchJson to reject");
    expect(error.message).not.toContain("SECRET");
    expect(error.endpoint).toBe("api.example.com/q");
  });

  it("retries network failures then reports them", async () => {
    const fetchImpl = vi.fn(async () => {
      throw new TypeError("fetch failed");
    });
    await expect(fetchJson("https://api.example.com/q", { schema, fetchImpl, sleep: noSleep, retries: 2 })).rejects.toMatchObject({ status: 0 });
    expect(fetchImpl).toHaveBeenCalledTimes(3);
  });
});

describe("fetchJson rate limit reset", () => {
  it("waits until the x-ratelimit-reset second when no retry-after is sent", async () => {
    const now = Date.now();
    const sleep = vi.fn(async () => {});
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce(new Response("{}", { status: 429, headers: { "x-ratelimit-reset": String(Math.ceil(now / 1000) + 4) } }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ ok: true }), { status: 200 }));
    const result = await fetchJson("https://api.example.com/x", { schema: z.object({ ok: z.boolean() }), fetchImpl, sleep });
    expect(result).toEqual({ ok: true });
    const waited = (sleep.mock.calls[0] as unknown as [number])[0];
    expect(waited).toBeGreaterThan(3_000);
    expect(waited).toBeLessThanOrEqual(5_300);
  });
});
