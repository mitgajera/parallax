import { VersionedTransaction } from "@solana/web3.js";
import { type ExpectedSwap, inspectOrderTransaction } from "@/lib/trade/inspect";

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

export function decodeOrderTransaction(base64: string, taker: string, expected: ExpectedSwap): DecodedOrder {
  let transaction: VersionedTransaction;
  try {
    transaction = VersionedTransaction.deserialize(base64ToBytes(base64));
  } catch {
    return { ok: false, error: "The transaction from the quote could not be read. Review again." };
  }
  const inspection = inspectOrderTransaction(transaction, taker, expected);
  if (!inspection.ok) {
    return { ok: false, error: "The transaction did not pass safety checks for your connected wallet. Not signing it." };
  }
  return { ok: true, transaction };
}

export function encodeSignedTransaction(transaction: VersionedTransaction): string {
  return bytesToBase64(transaction.serialize());
}

const BASE58_ALPHABET = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";

export function base58Encode(bytes: Uint8Array): string {
  const digits: number[] = [];
  for (const byte of bytes) {
    let carry = byte;
    for (let i = 0; i < digits.length; i++) {
      carry += digits[i] << 8;
      digits[i] = carry % 58;
      carry = Math.floor(carry / 58);
    }
    while (carry > 0) {
      digits.push(carry % 58);
      carry = Math.floor(carry / 58);
    }
  }
  let leading = "";
  for (const byte of bytes) {
    if (byte !== 0) break;
    leading += "1";
  }
  return leading + digits.reverse().map((digit) => BASE58_ALPHABET[digit]).join("");
}

export function transactionSignature(transaction: VersionedTransaction): string | null {
  const first = transaction.signatures[0];
  return first && first.length === 64 && first.some((byte) => byte !== 0) ? base58Encode(first) : null;
}
