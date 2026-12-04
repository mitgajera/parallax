import { z } from "zod";

export const PUBLIC_RPC_URL = "https://api.mainnet-beta.solana.com";
export const MINT_RPC_TIMEOUT_MS = 2_500;

const TOKEN_PROGRAMS = new Set(["TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA", "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb"]);

const mintAccountSchema = z.object({
  result: z.object({
    value: z
      .object({
        owner: z.string(),
        data: z.object({ parsed: z.object({ type: z.literal("mint"), info: z.object({ decimals: z.number().int().nonnegative() }) }) }),
      })
      .nullable(),
  }),
});

export class MintAccountError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "MintAccountError";
  }
}

export interface MintDecimalsReaderOptions {
  rpcUrl?: string;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
}

export type MintDecimalsReader = (mint: string) => Promise<number>;

export function createMintDecimalsReader(options: MintDecimalsReaderOptions = {}): MintDecimalsReader {
  const { rpcUrl = PUBLIC_RPC_URL, fetchImpl = fetch, timeoutMs = MINT_RPC_TIMEOUT_MS } = options;
  const known = new Map<string, number>();

  return async (mint: string) => {
    const cached = known.get(mint);
    if (cached !== undefined) return cached;
    const response = await fetchImpl(rpcUrl, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "getAccountInfo", params: [mint, { encoding: "jsonParsed" }] }),
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!response.ok) throw new Error(`RPC returned ${response.status}`);
    const parsed = mintAccountSchema.safeParse(await response.json());
    if (!parsed.success) throw new Error("RPC returned an unexpected body");
    const account = parsed.data.result.value;
    if (!account || !TOKEN_PROGRAMS.has(account.owner)) throw new MintAccountError(`${mint} is not a token mint`);
    const decimals = account.data.parsed.info.decimals;
    known.set(mint, decimals);
    return decimals;
  };
}
