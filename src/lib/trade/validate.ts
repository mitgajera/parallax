import { PublicKey, VersionedTransaction } from "@solana/web3.js";
import { z } from "zod";
import { TRADE_MAX_USD, TRADE_MIN_USD } from "./types";

export const MAX_BODY_BYTES = 64 * 1024;
export const MAX_REQUEST_ID_LENGTH = 128;
export const MAX_SIGNED_TX_BASE64_LENGTH = 4096;

const BASE58 = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
const BASE64 = /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/;

export function isWalletAddress(value: string): boolean {
  if (!BASE58.test(value)) return false;
  try {
    const key = new PublicKey(value);
    return key.toBase58() === value && PublicKey.isOnCurve(key.toBytes());
  } catch {
    return false;
  }
}

export const quoteRequestSchema = z.strictObject({
  mint: z.string().regex(BASE58, "mint must be a base58 address"),
  side: z.enum(["buy", "sell"]),
  sizeUsd: z
    .number()
    .refine(Number.isFinite, "sizeUsd must be finite")
    .refine((value) => value >= TRADE_MIN_USD && value <= TRADE_MAX_USD, `sizeUsd must be between ${TRADE_MIN_USD} and ${TRADE_MAX_USD}`),
  taker: z.string().refine(isWalletAddress, "taker must be a valid Solana wallet address").optional(),
});

export function hasSignature(signedTransaction: string): boolean {
  try {
    const tx = VersionedTransaction.deserialize(Buffer.from(signedTransaction, "base64"));
    return tx.signatures.length > 0 && tx.signatures.some((signature) => signature.some((byte) => byte !== 0));
  } catch {
    return false;
  }
}

export const executeRequestSchema = z.strictObject({
  requestId: z
    .string()
    .min(1)
    .max(MAX_REQUEST_ID_LENGTH)
    .regex(/^[A-Za-z0-9_-]+$/, "requestId has invalid characters"),
  signedTransaction: z
    .string()
    .min(1)
    .max(MAX_SIGNED_TX_BASE64_LENGTH)
    .regex(BASE64, "signedTransaction must be base64")
    .refine(hasSignature, "signedTransaction must be a signed versioned transaction"),
});

export class BodyError extends Error {
  constructor(
    readonly status: 400 | 413 | 415,
    message: string,
  ) {
    super(message);
    this.name = "BodyError";
  }
}

export async function readJsonBody(request: Request, maxBytes = MAX_BODY_BYTES): Promise<unknown> {
  const contentType = request.headers.get("content-type") ?? "";
  if (!/^application\/json\b/i.test(contentType)) throw new BodyError(415, "Content-Type must be application/json");
  const declared = Number(request.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > maxBytes) throw new BodyError(413, "Request body too large");
  if (!request.body) throw new BodyError(400, "Request body is required");

  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel().catch(() => undefined);
      throw new BodyError(413, "Request body too large");
    }
    chunks.push(value);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    throw new BodyError(400, "Request body must be valid JSON");
  }
}

export function firstIssue(error: z.ZodError): string {
  const issue = error.issues[0];
  if (!issue) return "Invalid request";
  const path = issue.path.join(".");
  return path ? `${path}: ${issue.message}` : issue.message;
}
