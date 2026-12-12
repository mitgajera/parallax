import { z } from "zod";
import { PUBLIC_RPC_URL } from "@/lib/sources/solana/mint";
import type { ProgramAccount } from "./supplement";

const BATCH_SIZE = 100;
const MAX_DATA_BYTES = 1024;
const pubkey = z.string().regex(/^[1-9A-HJ-NP-Za-km-z]{32,44}$/);
const accountsSchema = z.object({
  result: z.object({
    value: z.array(z.object({ owner: pubkey, data: z.tuple([z.string().max(4 * MAX_DATA_BYTES), z.literal("base64")]) }).nullable()),
  }),
});

export interface ReadAccountsOptions {
  rpcUrl?: string;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
}

export async function readProgramAccounts(addresses: string[], options: ReadAccountsOptions = {}): Promise<Map<string, ProgramAccount>> {
  const { rpcUrl = PUBLIC_RPC_URL, fetchImpl = fetch, timeoutMs = 15_000 } = options;
  const unique = [...new Set(addresses)].filter((address) => pubkey.safeParse(address).success);
  const result = new Map<string, ProgramAccount>();
  for (let i = 0; i < unique.length; i += BATCH_SIZE) {
    const batch = unique.slice(i, i + BATCH_SIZE);
    const response = await fetchImpl(rpcUrl, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "getMultipleAccounts",
        params: [batch, { encoding: "base64", dataSlice: { offset: 0, length: MAX_DATA_BYTES } }],
      }),
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!response.ok) throw new Error(`RPC returned ${response.status}`);
    const parsed = accountsSchema.safeParse(await response.json());
    if (!parsed.success || parsed.data.result.value.length !== batch.length) throw new Error("RPC returned an unexpected body");
    parsed.data.result.value.forEach((account, index) => {
      if (account) result.set(batch[index], { owner: account.owner, data: Uint8Array.from(Buffer.from(account.data[0], "base64")) });
    });
  }
  return result;
}
