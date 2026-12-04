import { readFileSync } from "node:fs";
import { join } from "node:path";
import { vi } from "vitest";

export function fixture<T = unknown>(name: string): T {
  return JSON.parse(readFileSync(join(__dirname, "__fixtures__", name), "utf8")) as T;
}

export const TEST_API_KEY = "test-key-not-real";

export function routedFetch(routes: Record<string, string>) {
  return vi.fn(async (input: string | URL | Request) => {
    const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url);
    const path = url.pathname.replace(/^\/api\/v3/, "");
    const key = `${path}${url.searchParams.has("asset_type") ? `?asset_type=${url.searchParams.get("asset_type")}` : ""}`;
    const file = routes[key];
    if (!file) return new Response(JSON.stringify({ error: "not found" }), { status: 404 });
    return new Response(readFileSync(join(__dirname, "__fixtures__", file), "utf8"), {
      status: 200,
      headers: { "content-type": "application/json" },
    });
  });
}
