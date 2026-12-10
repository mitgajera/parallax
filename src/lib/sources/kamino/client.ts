import { z } from "zod";
import { PUBLIC_RPC_URL } from "@/lib/sources/solana/mint";
import {
  decodeElevationGroups,
  decodeObligation,
  decodeReserve,
  type ElevationGroup,
  KLEND_PROGRAM_ID,
  type KaminoObligation,
  type KaminoReserve,
  LENDING_MARKET_OFFSET,
  OBLIGATION_HAS_DEBT_OFFSET,
  OBLIGATION_SIZE,
  OBLIGATION_SLICE_LENGTH,
  RESERVE_SIZE,
} from "./layout";

export interface KaminoMarketRef {
  address: string;
  name: string;
}

export const TOKENIZED_STOCK_MARKETS: KaminoMarketRef[] = [
  { address: "5wJeMrUYECGq41fxRESKALVcHnNX26TAWy4W98yULsua", name: "xStocks Market" },
  { address: "8BNUWRSibVasaAmhYpBCFpGgMisGKfVAf9ho3Cmf6vjr", name: "Sentora xStocks Market" },
  { address: "4iRHKGsTq3e4uut6e4PfyV9AEbNuXaMu9JaSP378p9qy", name: "Backpack Market" },
];

const HAS_DEBT_BYTES = "2";

const rpcErrorSchema = z.object({ error: z.object({ message: z.string() }) });
const programAccountsSchema = z.object({
  result: z.array(z.object({ pubkey: z.string(), account: z.object({ owner: z.string(), data: z.tuple([z.string(), z.literal("base64")]) }) })),
});
const accountInfoSchema = z.object({
  result: z.object({ value: z.object({ owner: z.string(), data: z.tuple([z.string(), z.literal("base64")]) }).nullable() }),
});

export interface KaminoMarketData {
  market: KaminoMarketRef;
  reserves: KaminoReserve[];
  obligations: KaminoObligation[];
  elevationGroups: Map<number, ElevationGroup>;
}

export interface KaminoClientOptions {
  rpcUrl?: string;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
}

export function createKaminoReader(options: KaminoClientOptions = {}) {
  const { rpcUrl = PUBLIC_RPC_URL, fetchImpl = fetch, timeoutMs = 25_000 } = options;

  async function call<S extends z.ZodType>(method: string, params: unknown[], schema: S): Promise<z.infer<S>> {
    const response = await fetchImpl(rpcUrl, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!response.ok) throw new Error(`RPC ${method} returned ${response.status}`);
    const body: unknown = await response.json();
    const failure = rpcErrorSchema.safeParse(body);
    if (failure.success) throw new Error(`RPC ${method} failed: ${failure.data.error.message}`);
    const parsed = schema.safeParse(body);
    if (!parsed.success) throw new Error(`RPC ${method} returned an unexpected body`);
    return parsed.data;
  }

  function marketFilter(market: string, dataSize: number) {
    return [{ dataSize }, { memcmp: { offset: LENDING_MARKET_OFFSET, bytes: market } }];
  }

  function decodeAccounts<T>(accounts: z.infer<typeof programAccountsSchema>["result"], decode: (address: string, data: Buffer) => T): T[] {
    return accounts
      .filter((entry) => entry.account.owner === KLEND_PROGRAM_ID)
      .map((entry) => decode(entry.pubkey, Buffer.from(entry.account.data[0], "base64")));
  }

  return async function readMarket(market: KaminoMarketRef): Promise<KaminoMarketData> {
    const [reserveAccounts, obligationAccounts, marketAccount] = await Promise.all([
      call("getProgramAccounts", [KLEND_PROGRAM_ID, { encoding: "base64", filters: marketFilter(market.address, RESERVE_SIZE) }], programAccountsSchema),
      call(
        "getProgramAccounts",
        [
          KLEND_PROGRAM_ID,
          {
            encoding: "base64",
            dataSlice: { offset: 0, length: OBLIGATION_SLICE_LENGTH },
            filters: [...marketFilter(market.address, OBLIGATION_SIZE), { memcmp: { offset: OBLIGATION_HAS_DEBT_OFFSET, bytes: HAS_DEBT_BYTES } }],
          },
        ],
        programAccountsSchema,
      ),
      call("getAccountInfo", [market.address, { encoding: "base64" }], accountInfoSchema),
    ]);
    const marketValue = marketAccount.result.value;
    if (!marketValue || marketValue.owner !== KLEND_PROGRAM_ID) throw new Error(`${market.address} is not a Kamino lending market`);
    return {
      market,
      reserves: decodeAccounts(reserveAccounts.result, decodeReserve),
      obligations: decodeAccounts(obligationAccounts.result, decodeObligation),
      elevationGroups: decodeElevationGroups(Buffer.from(marketValue.data[0], "base64")),
    };
  };
}
