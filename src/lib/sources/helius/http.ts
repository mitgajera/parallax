import type { z } from "zod";

export const HELIUS_TIMEOUT_MS = 8_000;
export const HELIUS_MAX_RESPONSE_BYTES = 8 * 1024 * 1024;

export class HeliusError extends Error {
  constructor(
    readonly status: number,
    readonly operation: string,
    reason: string,
  ) {
    super(`Helius ${operation} ${reason}`);
    this.name = "HeliusError";
  }
}

export interface HeliusRequest<S extends z.ZodType> {
  operation: string;
  url: string;
  method?: "GET" | "POST" | "PUT" | "DELETE";
  body?: unknown;
  schema: S;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
  maxBytes?: number;
}

async function readCapped(response: Response, maxBytes: number, operation: string): Promise<string> {
  const declared = Number(response.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > maxBytes) throw new HeliusError(response.status, operation, "response too large");
  if (!response.body) return "";
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel().catch(() => undefined);
      throw new HeliusError(response.status, operation, "response too large");
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks).toString("utf8");
}

// The URL carries the API key, so errors name only the operation and never the URL or upstream body.
export async function heliusRequest<S extends z.ZodType>(request: HeliusRequest<S>): Promise<z.infer<S>> {
  const { operation, url, method = "GET", body, schema, fetchImpl = fetch, timeoutMs = HELIUS_TIMEOUT_MS, maxBytes = HELIUS_MAX_RESPONSE_BYTES } = request;
  let response: Response;
  try {
    response = await fetchImpl(url, {
      method,
      headers: { accept: "application/json", ...(body === undefined ? {} : { "content-type": "application/json" }) },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (error) {
    throw new HeliusError(0, operation, `failed: ${error instanceof Error ? error.name : "unknown"}`);
  }
  if (!response.ok) {
    await response.body?.cancel().catch(() => undefined);
    throw new HeliusError(response.status, operation, `returned ${response.status}`);
  }
  const text = await readCapped(response, maxBytes, operation);
  let json: unknown;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    throw new HeliusError(response.status, operation, "returned invalid JSON");
  }
  const parsed = schema.safeParse(json);
  if (!parsed.success) throw new HeliusError(response.status, operation, "returned an unexpected shape");
  return parsed.data;
}
