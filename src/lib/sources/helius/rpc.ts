import { z } from "zod";
import { heliusRpcUrl } from "@/lib/env";
import { HeliusError, heliusRequest } from "./http";

export const RPC_TIMEOUT_MS = 20_000;
export const RPC_CONCURRENCY = 4;
export const RPC_MAX_CALLS = 3_000;
export const RPC_MAX_RETRIES = 4;
export const RPC_BACKOFF_MS = 500;

export class HeliusRpcError extends Error {
  constructor(
    readonly operation: string,
    readonly code: number | null,
  ) {
    super(`Helius ${operation} returned an RPC error${code === null ? "" : ` ${code}`}`);
    this.name = "HeliusRpcError";
  }
}

export class HeliusBudgetError extends Error {
  constructor(readonly maxCalls: number) {
    super(`Helius call budget of ${maxCalls} is exhausted`);
    this.name = "HeliusBudgetError";
  }
}

export interface HeliusRpcStats {
  calls: number;
  retries: number;
  failures: number;
  byMethod: Record<string, number>;
}

export interface HeliusRpc {
  call<S extends z.ZodType>(method: string, params: unknown, result: S): Promise<z.infer<S>>;
  stats(): HeliusRpcStats;
}

export interface HeliusRpcOptions {
  apiKey: string;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
  concurrency?: number;
  maxCalls?: number;
  maxRetries?: number;
  backoffMs?: number;
  sleep?: (ms: number) => Promise<void>;
}

const rpcError = z.object({ error: z.object({ code: z.number().int().optional(), message: z.string().max(2000).optional() }) });

// A bounded JSON-RPC client for offline registry jobs: a fixed number of requests in flight, retries with exponential backoff
// only on HTTP 429, and a hard cap on requests per run (retries included) so a bad input can never fan out into unbounded spend.
export function createHeliusRpc(options: HeliusRpcOptions): HeliusRpc {
  const {
    apiKey,
    fetchImpl = fetch,
    timeoutMs = RPC_TIMEOUT_MS,
    concurrency = RPC_CONCURRENCY,
    maxCalls = RPC_MAX_CALLS,
    maxRetries = RPC_MAX_RETRIES,
    backoffMs = RPC_BACKOFF_MS,
    sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)),
  } = options;
  const url = heliusRpcUrl(apiKey);
  const stats: HeliusRpcStats = { calls: 0, retries: 0, failures: 0, byMethod: {} };
  let active = 0;
  const waiting: Array<() => void> = [];

  async function acquire(): Promise<void> {
    if (active < concurrency) {
      active++;
      return;
    }
    await new Promise<void>((resolve) => waiting.push(resolve));
  }
  function release(): void {
    const next = waiting.shift();
    if (next) next();
    else active--;
  }

  async function call<S extends z.ZodType>(method: string, params: unknown, result: S): Promise<z.infer<S>> {
    const schema = z.union([z.object({ result }), rpcError]);
    await acquire();
    try {
      for (let attempt = 0; ; attempt++) {
        if (stats.calls >= maxCalls) throw new HeliusBudgetError(maxCalls);
        stats.calls++;
        stats.byMethod[method] = (stats.byMethod[method] ?? 0) + 1;
        try {
          const body = await heliusRequest({
            operation: method,
            url,
            method: "POST",
            body: { jsonrpc: "2.0", id: 1, method, params },
            schema,
            fetchImpl,
            timeoutMs,
          });
          if ("error" in body) throw new HeliusRpcError(method, body.error.code ?? null);
          return (body as { result: z.infer<S> }).result;
        } catch (error) {
          if (error instanceof HeliusError && error.status === 429 && attempt < maxRetries) {
            stats.retries++;
            await sleep(backoffMs * 2 ** attempt);
            continue;
          }
          stats.failures++;
          throw error;
        }
      }
    } finally {
      release();
    }
  }

  return { call, stats: () => ({ ...stats, byMethod: { ...stats.byMethod } }) };
}
