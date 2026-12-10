import { Connection, Keypair, PublicKey, Transaction, TransactionInstruction } from "@solana/web3.js";
import { base58Decode, base58Encode } from "./base58";
import { z } from "zod";
import { PUBLIC_RPC_URL } from "./mint";

export const MEMO_PROGRAM_ID = new PublicKey("MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr");
export const MAX_MEMO_BYTES = 500;

const secretArraySchema = z.array(z.number().int().min(0).max(255)).length(64);

export function parseSignerSecret(value: string | undefined): Keypair | null {
  const trimmed = value?.trim();
  if (!trimmed) return null;
  try {
    const bytes = trimmed.startsWith("[") ? Uint8Array.from(secretArraySchema.parse(JSON.parse(trimmed))) : base58Decode(trimmed);
    if (bytes.length !== 64) return null;
    return Keypair.fromSecretKey(bytes);
  } catch {
    return null;
  }
}

export function memoInstruction(memo: string, signer: PublicKey): TransactionInstruction {
  const data = Buffer.from(memo, "utf8");
  if (data.length > MAX_MEMO_BYTES) throw new RangeError(`Memo is ${data.length} bytes, over ${MAX_MEMO_BYTES}`);
  return new TransactionInstruction({ programId: MEMO_PROGRAM_ID, keys: [{ pubkey: signer, isSigner: true, isWritable: false }], data });
}

export type SignatureState = "confirmed" | "failed" | "unknown";

export interface SignatureStatus {
  state: SignatureState;
  blockTime: number | null;
}

export interface SignedMemo {
  signature: string;
  rawTransaction: string;
  lastValidBlockHeight: number;
}

export interface MemoSender {
  signer: string;
  sign(memo: string): Promise<SignedMemo>;
  send(transaction: SignedMemo): Promise<void>;
  status(signature: string): Promise<SignatureStatus>;
  blockHeight(): Promise<number>;
}

export function createMemoSender(signer: Keypair, rpcUrl: string = PUBLIC_RPC_URL): MemoSender {
  const connection = new Connection(rpcUrl, "confirmed");
  return {
    signer: signer.publicKey.toBase58(),
    async sign(memo) {
      const { blockhash, lastValidBlockHeight } = await connection.getLatestBlockhash("confirmed");
      const transaction = new Transaction({ feePayer: signer.publicKey, blockhash, lastValidBlockHeight }).add(memoInstruction(memo, signer.publicKey));
      transaction.sign(signer);
      return {
        signature: base58Encode(transaction.signature!),
        rawTransaction: transaction.serialize().toString("base64"),
        lastValidBlockHeight,
      };
    },
    async send({ signature, rawTransaction, lastValidBlockHeight }) {
      const raw = Buffer.from(rawTransaction, "base64");
      const blockhash = Transaction.from(raw).recentBlockhash!;
      await connection.sendRawTransaction(raw, { skipPreflight: false, preflightCommitment: "confirmed", maxRetries: 3 });
      const result = await connection.confirmTransaction({ signature, blockhash, lastValidBlockHeight }, "confirmed");
      if (result.value.err) throw new Error("memo transaction failed onchain");
    },
    async status(signature) {
      const { value } = await connection.getSignatureStatuses([signature], { searchTransactionHistory: true });
      const entry = value[0];
      if (!entry) return { state: "unknown", blockTime: null };
      if (entry.err) return { state: "failed", blockTime: null };
      if (entry.confirmationStatus !== "confirmed" && entry.confirmationStatus !== "finalized") return { state: "unknown", blockTime: null };
      const seconds = await connection.getBlockTime(entry.slot).catch(() => null);
      return { state: "confirmed", blockTime: seconds === null ? null : seconds * 1000 };
    },
    blockHeight() {
      return connection.getBlockHeight("confirmed");
    },
  };
}
