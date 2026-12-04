import { PublicKey, type VersionedTransaction } from "@solana/web3.js";

const SYSTEM_PROGRAM = "11111111111111111111111111111111";
const COMPUTE_BUDGET_PROGRAM = "ComputeBudget111111111111111111111111111111";
const ATA_PROGRAM = "ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL";
const TOKEN_PROGRAM = "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA";
const WRAPPED_SOL_MINT = "So11111111111111111111111111111111111111112";

export const ALLOWED_PROGRAMS: ReadonlySet<string> = new Set([
  COMPUTE_BUDGET_PROGRAM,
  ATA_PROGRAM,
  SYSTEM_PROGRAM,
  TOKEN_PROGRAM,
  "JUP6LkbZbjS1jKKwapdHNy74zcZ3tLUZoi5QNyVTaV4",
  "proVF4pMXVaYqmy4NjniPh4pqKNfMmsihgd4wdkCX3u",
  "61DFfeTKM7trxYcPQCM78bJ794ddZprZpAwAnLiwTpYH",
  "jupgfSgfuAXv4B6R2Uxu85Z1qdzgju79s6MfZekN6XS",
  "KeccakSecp256k11111111111111111111111111111",
  "XzTT4XB8m7sLD2xi6snefSasaswsKCxx5Tifjondogm",
]);

export const MAX_TAKER_SOL_TRANSFER_LAMPORTS = 3_000_000n;
export const MAX_TAKER_PRIORITY_FEE_LAMPORTS = 5_000_000n;
const MAX_COMPUTE_UNITS = 1_400_000n;

const SYSTEM_TRANSFER = 2;
const TOKEN_CLOSE_ACCOUNT = 9;
const ATA_CREATE = 0;
const ATA_CREATE_IDEMPOTENT = 1;
const CB_REQUEST_HEAP_FRAME = 1;
const CB_SET_LIMIT = 2;
const CB_SET_PRICE = 3;
const CB_SET_LOADED_DATA_LIMIT = 4;

export type Inspection = { ok: true } | { ok: false; reason: string };

function wrappedSolAccount(owner: string): string {
  const [address] = PublicKey.findProgramAddressSync(
    [new PublicKey(owner).toBuffer(), new PublicKey(TOKEN_PROGRAM).toBuffer(), new PublicKey(WRAPPED_SOL_MINT).toBuffer()],
    new PublicKey(ATA_PROGRAM),
  );
  return address.toBase58();
}

function readU32(data: Uint8Array, offset: number): number | null {
  if (data.length < offset + 4) return null;
  return new DataView(data.buffer, data.byteOffset + offset, 4).getUint32(0, true);
}

function readU64(data: Uint8Array, offset: number): bigint | null {
  if (data.length < offset + 8) return null;
  return new DataView(data.buffer, data.byteOffset + offset, 8).getBigUint64(0, true);
}

export function inspectOrderTransaction(tx: VersionedTransaction, taker: string): Inspection {
  const message = tx.message;
  if (message.version !== 0) return { ok: false, reason: "not a v0 transaction" };
  const keys = message.staticAccountKeys.map((key) => key.toBase58());
  const signers = keys.slice(0, message.header.numRequiredSignatures);
  if (!signers.includes(taker)) return { ok: false, reason: "taker is not a required signer" };
  const takerPaysFees = keys[0] === taker;
  const key = (index: number | undefined) => (index !== undefined && index < keys.length ? keys[index] : null);

  let takerLamportsOut = 0n;
  let computeUnitLimit: bigint | null = null;
  let microLamportsPerUnit = 0n;
  let wrappedSol: string | null = null;

  for (const ix of message.compiledInstructions) {
    const program = key(ix.programIdIndex);
    if (program === null || !ALLOWED_PROGRAMS.has(program)) return { ok: false, reason: `program ${program ?? "from lookup table"} is not allowed` };
    const data = ix.data;
    const accounts = ix.accountKeyIndexes;

    if (program === SYSTEM_PROGRAM) {
      const lamports = readU64(data, 4);
      if (readU32(data, 0) !== SYSTEM_TRANSFER || data.length !== 12 || lamports === null) {
        return { ok: false, reason: "System Program instruction other than a transfer" };
      }
      if (key(accounts[0]) === taker) takerLamportsOut += lamports;
    } else if (program === TOKEN_PROGRAM) {
      if (data[0] !== TOKEN_CLOSE_ACCOUNT || data.length !== 1) return { ok: false, reason: `token instruction ${data[0] ?? "empty"} is not allowed` };
      wrappedSol ??= wrappedSolAccount(taker);
      if (key(accounts[0]) !== wrappedSol || key(accounts[1]) !== taker || key(accounts[2]) !== taker) {
        return { ok: false, reason: "token account close other than the taker's wrapped SOL account" };
      }
    } else if (program === ATA_PROGRAM) {
      if (data.length > 1 || (data.length === 1 && data[0] !== ATA_CREATE && data[0] !== ATA_CREATE_IDEMPOTENT)) {
        return { ok: false, reason: "associated token instruction other than create" };
      }
    } else if (program === COMPUTE_BUDGET_PROGRAM) {
      const kind = data[0];
      if (kind === CB_SET_LIMIT) {
        const limit = readU32(data, 1);
        if (limit === null) return { ok: false, reason: "malformed compute unit limit" };
        computeUnitLimit = BigInt(limit);
      } else if (kind === CB_SET_PRICE) {
        const price = readU64(data, 1);
        if (price === null) return { ok: false, reason: "malformed compute unit price" };
        microLamportsPerUnit = price;
      } else if (kind !== CB_REQUEST_HEAP_FRAME && kind !== CB_SET_LOADED_DATA_LIMIT) {
        return { ok: false, reason: "unknown compute budget instruction" };
      }
    }
  }

  if (takerLamportsOut > MAX_TAKER_SOL_TRANSFER_LAMPORTS) return { ok: false, reason: "moves too much SOL out of the taker wallet" };
  if (takerPaysFees) {
    const units = computeUnitLimit === null || computeUnitLimit > MAX_COMPUTE_UNITS ? MAX_COMPUTE_UNITS : computeUnitLimit;
    const priorityFee = (microLamportsPerUnit * units + 999_999n) / 1_000_000n;
    if (priorityFee > MAX_TAKER_PRIORITY_FEE_LAMPORTS) return { ok: false, reason: "priority fee is too high" };
  }
  return { ok: true };
}
