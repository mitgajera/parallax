import { z } from "zod";
import { HeliusError } from "./http";
import { HeliusBudgetError, HeliusRpcError, type HeliusRpc } from "./rpc";

export const SIGNATURE_PAGE_LIMIT = 1_000;
export const SIGNATURE_MAX_PAGES = 10;
const PUBKEY = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
const TOKEN_PROGRAMS = new Set(["TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA", "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb"]);
const INIT_TYPES = new Set(["initializeMint", "initializeMint2"]);

const address = z.string().max(64);
const signature = z.string().regex(/^[1-9A-HJ-NP-Za-km-z]{64,88}$/);
const instruction = z.object({ programId: address, parsed: z.unknown().optional() });
const parsedTransaction = z.object({
  transaction: z.object({
    signatures: z.array(signature).min(1).max(64),
    message: z.object({
      accountKeys: z.array(z.object({ pubkey: address, signer: z.boolean() })).max(512),
      instructions: z.array(instruction).max(512),
    }),
  }),
  meta: z.object({
    err: z.unknown(),
    innerInstructions: z
      .array(z.object({ index: z.number().int().nonnegative(), instructions: z.array(instruction).max(4096) }))
      .max(512)
      .nullish(),
  }),
});
const initInfo = z.object({ type: z.string().max(64), info: z.object({ mint: address }) });

const transactionsForAddressSchema = z.object({ data: z.array(parsedTransaction).max(1) });
const signaturesSchema = z.array(z.object({ signature, err: z.unknown() })).max(SIGNATURE_PAGE_LIMIT);
const transactionSchema = parsedTransaction.nullable();

export type ParsedTransaction = z.infer<typeof parsedTransaction>;

export type Creation = { ok: true; signature: string; signers: string[] } | { ok: false; reason: string };

// A mint's creation is the transaction that ran InitializeMint (or InitializeMint2) for it through a token program. That can only
// succeed once per account, and only in a transaction the mint's creator signed, so the creation's signers are onchain proof of
// who made the mint. Anything unexpected fails closed with a reason.
export function verifyCreation(mint: string, transaction: ParsedTransaction | null): Creation {
  if (!transaction) return { ok: false, reason: "creation transaction not found" };
  if (transaction.meta.err !== null && transaction.meta.err !== undefined) return { ok: false, reason: "earliest transaction failed" };
  const instructions = [
    ...transaction.transaction.message.instructions,
    ...(transaction.meta.innerInstructions ?? []).flatMap((group) => group.instructions),
  ];
  const inits = instructions.flatMap((ix) => {
    if (!TOKEN_PROGRAMS.has(ix.programId)) return [];
    const parsed = initInfo.safeParse(ix.parsed);
    return parsed.success && INIT_TYPES.has(parsed.data.type) ? [parsed.data.info.mint] : [];
  });
  if (inits.length === 0) return { ok: false, reason: "earliest transaction does not initialize a mint" };
  if (!inits.includes(mint)) return { ok: false, reason: "earliest transaction initializes a different mint" };
  const signers = transaction.transaction.message.accountKeys.filter((key) => key.signer).map((key) => key.pubkey);
  return { ok: true, signature: transaction.transaction.signatures[0], signers };
}

const txConfig = { encoding: "jsonParsed", maxSupportedTransactionVersion: 0, commitment: "finalized" };

async function earliestViaSignatures(rpc: HeliusRpc, mint: string, maxPages: number): Promise<ParsedTransaction | null | "unbounded"> {
  let before: string | undefined;
  let oldest: string | null = null;
  for (let page = 0; page < maxPages; page++) {
    const params = { limit: SIGNATURE_PAGE_LIMIT, commitment: "finalized", ...(before ? { before } : {}) };
    const entries = await rpc.call("getSignaturesForAddress", [mint, params], signaturesSchema);
    for (const entry of entries) if (entry.err === null || entry.err === undefined) oldest = entry.signature;
    if (entries.length < SIGNATURE_PAGE_LIMIT) {
      return oldest ? rpc.call("getTransaction", [oldest, txConfig], transactionSchema) : null;
    }
    before = entries[entries.length - 1].signature;
  }
  return "unbounded";
}

export async function readCreation(rpc: HeliusRpc, mint: string, maxSignaturePages = SIGNATURE_MAX_PAGES): Promise<Creation> {
  if (!PUBKEY.test(mint)) return { ok: false, reason: "invalid mint address" };
  try {
    let transaction: ParsedTransaction | null;
    try {
      const params = { transactionDetails: "full", sortOrder: "asc", limit: 1, filters: { status: "succeeded" }, ...txConfig };
      const page = await rpc.call("getTransactionsForAddress", [mint, params], transactionsForAddressSchema);
      transaction = page.data[0] ?? null;
    } catch (error) {
      const unsupported = error instanceof HeliusRpcError || (error instanceof HeliusError && [400, 403, 404].includes(error.status));
      if (!unsupported) throw error;
      const found = await earliestViaSignatures(rpc, mint, maxSignaturePages);
      if (found === "unbounded") return { ok: false, reason: "creation transaction not found within bounds" };
      transaction = found;
    }
    return verifyCreation(mint, transaction);
  } catch (error) {
    if (error instanceof HeliusBudgetError) return { ok: false, reason: "Helius call budget exhausted" };
    return { ok: false, reason: error instanceof Error ? error.message : "creation lookup failed" };
  }
}

export async function readCreations(rpc: HeliusRpc, mints: string[]): Promise<Map<string, Creation>> {
  const unique = [...new Set(mints)];
  const results = await Promise.all(unique.map(async (mint) => [mint, await readCreation(rpc, mint)] as const));
  return new Map(results);
}
