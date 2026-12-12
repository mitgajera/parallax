import { createHash, createPublicKey, verify } from "node:crypto";
import type { Sql } from "@/lib/db/client";
import { base58Decode } from "@/lib/sources/solana/base58";

export const WALLET_PROOF_TTL_MS = 5 * 60 * 1000;
export const NONCE_PATTERN = /^[A-Za-z0-9_-]{43}$/;
const ED25519_SPKI_PREFIX = Buffer.from("302a300506032b6570032100", "hex");

export interface ProofMessageInput {
  domain: string;
  wallet: string;
  chatId: number;
  account: string;
  nonce: string;
  issuedAt: number;
  expiresAt: number;
}

export function proofMessage(input: ProofMessageInput): string {
  return [
    `${input.domain} wants you to verify this wallet for Parallax trade alerts.`,
    "Signing proves you own the wallet. It sends no transaction and costs nothing.",
    "",
    `Wallet: ${input.wallet}`,
    `Telegram chat: ${input.chatId}`,
    `Account: ${input.account}`,
    `Nonce: ${input.nonce}`,
    `Issued at: ${new Date(input.issuedAt).toISOString()}`,
    `Expires at: ${new Date(input.expiresAt).toISOString()}`,
  ].join("\n");
}

export function verifyWalletSignature(wallet: string, message: string, signature: Uint8Array): boolean {
  if (signature.length !== 64) return false;
  let raw: Uint8Array;
  try {
    raw = base58Decode(wallet);
  } catch {
    return false;
  }
  if (raw.length !== 32) return false;
  try {
    const key = createPublicKey({ key: Buffer.concat([ED25519_SPKI_PREFIX, Buffer.from(raw)]), format: "der", type: "spki" });
    return verify(null, Buffer.from(message, "utf8"), key, Buffer.from(signature));
  } catch {
    return false;
  }
}

function hashNonce(nonce: string): string {
  return createHash("sha256").update(`wallet-proof:${nonce}`).digest("hex");
}

export async function createProof(db: Sql, proof: { privyUserId: string; chatId: number; wallet: string; nonce: string; message: string; now: number }): Promise<void> {
  await db.begin(async (tx) => {
    await tx`DELETE FROM wallet_proofs WHERE privy_user_id = ${proof.privyUserId} OR expires_at <= ${new Date(proof.now)}`;
    await tx`
      INSERT INTO wallet_proofs (nonce_hash, privy_user_id, chat_id, wallet, message, created_at, expires_at)
      VALUES (${hashNonce(proof.nonce)}, ${proof.privyUserId}, ${proof.chatId}, ${proof.wallet}, ${proof.message}, ${new Date(proof.now)}, ${new Date(proof.now + WALLET_PROOF_TTL_MS)})`;
  });
}

export interface PendingProof {
  chatId: number;
  wallet: string;
  message: string;
  expired: boolean;
}

// Single use: the proof is deleted by the first attempt, whatever the outcome.
export async function consumeProof(db: Sql, privyUserId: string, nonce: string, now: number): Promise<PendingProof | null> {
  const [row] = await db<{ chat_id: string; wallet: string; message: string; expires_at: Date }[]>`
    DELETE FROM wallet_proofs WHERE nonce_hash = ${hashNonce(nonce)} AND privy_user_id = ${privyUserId}
    RETURNING chat_id, wallet, message, expires_at`;
  if (!row) return null;
  return { chatId: Number(row.chat_id), wallet: row.wallet, message: row.message, expired: row.expires_at.getTime() <= now };
}

export async function applyVerifiedWallet(db: Sql, privyUserId: string, chatId: number, wallet: string, now: number): Promise<"verified" | "gone"> {
  return db.begin(async (tx) => {
    const [chat] = await tx<{ wallet: string | null }[]>`SELECT wallet FROM alert_chats WHERE chat_id = ${chatId} AND privy_user_id = ${privyUserId} FOR UPDATE`;
    if (!chat) return "gone" as const;
    if (chat.wallet !== wallet) {
      await tx`UPDATE alert_chats SET wallet = ${wallet}, wallet_checked_at = NULL, updated_at = now() WHERE chat_id = ${chatId}`;
      await tx`DELETE FROM alert_follows WHERE chat_id = ${chatId} AND held AND NOT followed`;
      await tx`UPDATE alert_follows SET held = false WHERE chat_id = ${chatId} AND held`;
    }
    await tx`UPDATE alert_chats SET verified_wallet = ${wallet}, wallet_verified_at = ${new Date(now)}, updated_at = now() WHERE chat_id = ${chatId}`;
    return "verified" as const;
  });
}
