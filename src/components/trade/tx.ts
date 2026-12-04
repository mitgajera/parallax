import { VersionedTransaction } from "@solana/web3.js";

export function base64ToBytes(value: string): Uint8Array {
  const binary = atob(value);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

export function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

export type DecodedOrder = { ok: true; transaction: VersionedTransaction } | { ok: false; error: string };

export function decodeOrderTransaction(base64: string, expectedPayer: string): DecodedOrder {
  let transaction: VersionedTransaction;
  try {
    transaction = VersionedTransaction.deserialize(base64ToBytes(base64));
  } catch {
    return { ok: false, error: "The transaction from the quote could not be read. Review again." };
  }
  const payer = transaction.message.staticAccountKeys[0]?.toBase58();
  if (payer !== expectedPayer) {
    return { ok: false, error: "The transaction is not paid by your connected wallet. Not signing it." };
  }
  return { ok: true, transaction };
}

export function encodeSignedTransaction(transaction: VersionedTransaction): string {
  return bytesToBase64(transaction.serialize());
}
