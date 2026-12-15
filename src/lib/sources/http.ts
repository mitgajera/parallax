import type { z } from "zod";

export class HttpError extends Error {
  constructor(
    readonly status: number,
    readonly endpoint: string,
    message: string,
  ) {
    super(message);
    this.name = "HttpError";
  }
}

export interface FetchJsonOptions<S extends z.ZodType> {
  schema: S;
  headers?: Record<string, string>;
  timeoutMs?: number;
  retries?: number;
  fetchImpl?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
}

const defaultSleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

function endpointOf(url: string): string {
  const parsed = new URL(url);
  return `${parsed.host}${parsed.pathname}`;
}

function retryDelayMs(attempt: number, retryAfter: string | null, rateLimitReset: string | null = null): number {
  const seconds = retryAfter ? Number(retryAfter) : Number.NaN;
  if (Number.isFinite(seconds) && seconds >= 0) return Math.min(seconds * 1000, 30_000);
  // Jupiter sends no retry-after on 429, only the epoch second its window resets.
  const reset = rateLimitReset ? Number(rateLimitReset) * 1000 - Date.now() : Number.NaN;
  if (Number.isFinite(reset) && reset > 0) return Math.min(reset + 250, 12_000);
  return 500 * 2 ** attempt;
}

export async function fetchJson<S extends z.ZodType>(
  url: string,
  options: FetchJsonOptions<S>,
): Promise<z.infer<S>> {
  const { schema, headers, timeoutMs = 10_000, retries = 2, fetchImpl = fetch, sleep = defaultSleep } = options;
  const endpoint = endpointOf(url);

  for (let attempt = 0; ; attempt++) {
    let response: Response;
    try {
      response = await fetchImpl(url, {
        headers: { accept: "application/json", ...headers },
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (error) {
      if (attempt < retries) {
        await sleep(retryDelayMs(attempt, null));
        continue;
      }
      throw new HttpError(0, endpoint, `Request to ${endpoint} failed: ${(error as Error).name}`);
    }

    if (response.status === 429 || response.status >= 500) {
      if (attempt < retries) {
        await sleep(retryDelayMs(attempt, response.headers.get("retry-after"), response.headers.get("x-ratelimit-reset")));
        continue;
      }
    }

    if (!response.ok) {
      throw new HttpError(response.status, endpoint, `Request to ${endpoint} returned ${response.status}`);
    }

    const body: unknown = await response.json();
    const parsed = schema.safeParse(body);
    if (!parsed.success) {
      throw new HttpError(response.status, endpoint, `Unexpected response shape from ${endpoint}: ${parsed.error.message}`);
    }
    return parsed.data;
  }
}
