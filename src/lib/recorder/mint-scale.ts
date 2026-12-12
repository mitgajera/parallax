import { z } from "zod";
import type { ScaledUiMultiplier } from "@/lib/domain/types";

const TOKEN_PROGRAMS = new Set(["TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA", "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb"]);
const BATCH_SIZE = 100;
const decimalString = z.string().regex(/^\d+(\.\d+)?$/);

const scaledUiStateSchema = z.object({
  multiplier: decimalString,
  newMultiplier: decimalString,
  newMultiplierEffectiveTimestamp: z.number().int().nonnegative(),
});

const parsedMintSchema = z.object({
  parsed: z.object({
    type: z.literal("mint"),
    info: z.object({
      decimals: z.number().int().nonnegative(),
      extensions: z.array(z.object({ extension: z.string(), state: z.unknown() })).optional(),
    }),
  }),
});

const responseSchema = z.object({
  result: z.object({ value: z.array(z.object({ owner: z.string(), data: z.unknown() }).nullable()) }),
});

export interface MintScale {
  decimals: number;
  multiplier: ScaledUiMultiplier | null;
}

// Extensions known not to change how a raw amount is displayed, plus the scaled UI one handled below.
const DISPLAY_NEUTRAL_EXTENSIONS = new Set([
  "scaledUiAmountConfig",
  "metadataPointer",
  "tokenMetadata",
  "groupPointer",
  "groupMemberPointer",
  "tokenGroup",
  "tokenGroupMember",
  "mintCloseAuthority",
  "permanentDelegate",
  "transferHook",
  "defaultAccountState",
  "pausableConfig",
  "confidentialTransferMint",
  "transferFeeConfig",
]);

export type MintScaleReader = (mints: string[]) => Promise<Map<string, MintScale>>;

function positive(value: string): number | null {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
}

export function parseMintScale(account: { owner: string; data: unknown } | null): MintScale | null {
  if (!account || !TOKEN_PROGRAMS.has(account.owner)) return null;
  const parsed = parsedMintSchema.safeParse(account.data);
  if (!parsed.success) return null;
  const { decimals, extensions = [] } = parsed.data.parsed.info;
  if (extensions.some((entry) => !DISPLAY_NEUTRAL_EXTENSIONS.has(entry.extension))) return null;
  const scaled = extensions.find((entry) => entry.extension === "scaledUiAmountConfig");
  if (!scaled) return { decimals, multiplier: null };
  const state = scaledUiStateSchema.safeParse(scaled.state);
  if (!state.success) return null;
  const current = positive(state.data.multiplier);
  const next = positive(state.data.newMultiplier);
  if (current === null || next === null) return null;
  return { decimals, multiplier: { current, next, nextEffectiveAt: state.data.newMultiplierEffectiveTimestamp * 1000 } };
}

export function createMintScaleReader(options: { rpcUrl: string; fetchImpl?: typeof fetch; timeoutMs?: number }): MintScaleReader {
  const { rpcUrl, fetchImpl = fetch, timeoutMs = 8_000 } = options;
  return async (mints) => {
    const unique = [...new Set(mints)];
    const result = new Map<string, MintScale>();
    for (let i = 0; i < unique.length; i += BATCH_SIZE) {
      const batch = unique.slice(i, i + BATCH_SIZE);
      const response = await fetchImpl(rpcUrl, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "getMultipleAccounts", params: [batch, { encoding: "jsonParsed" }] }),
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (!response.ok) throw new Error(`RPC returned ${response.status}`);
      const parsed = responseSchema.safeParse(await response.json());
      if (!parsed.success || parsed.data.result.value.length !== batch.length) throw new Error("RPC returned an unexpected body");
      parsed.data.result.value.forEach((account, index) => {
        const scale = parseMintScale(account);
        if (scale) result.set(batch[index], scale);
      });
    }
    return result;
  };
}
