import { Keypair, PublicKey } from "@solana/web3.js";
import { describe, expect, it } from "vitest";
import { base58Decode, base58Encode } from "./base58";
import { MAX_MEMO_BYTES, MEMO_PROGRAM_ID, memoInstruction, parseSignerSecret } from "./memo";

describe("base58", () => {
  it("round-trips bytes including leading zeros", () => {
    const bytes = Uint8Array.from([0, 0, 1, 2, 255, 128, 7]);
    expect(base58Decode(base58Encode(bytes))).toEqual(bytes);
  });

  it("matches web3.js public key encoding", () => {
    const key = Keypair.generate().publicKey;
    expect(base58Encode(key.toBytes())).toBe(key.toBase58());
    expect(new PublicKey(base58Decode(key.toBase58())).equals(key)).toBe(true);
  });

  it("rejects characters outside the alphabet", () => {
    expect(() => base58Decode("0OIl")).toThrow(/base58/);
  });
});

describe("parseSignerSecret", () => {
  const keypair = Keypair.generate();

  it("accepts a solana-keygen JSON array", () => {
    expect(parseSignerSecret(JSON.stringify([...keypair.secretKey]))?.publicKey.equals(keypair.publicKey)).toBe(true);
  });

  it("accepts a base58 secret", () => {
    expect(parseSignerSecret(base58Encode(keypair.secretKey))?.publicKey.equals(keypair.publicKey)).toBe(true);
  });

  it("returns null for empty or malformed values", () => {
    expect(parseSignerSecret(undefined)).toBeNull();
    expect(parseSignerSecret("  ")).toBeNull();
    expect(parseSignerSecret("[1,2,3]")).toBeNull();
    expect(parseSignerSecret("not-a-key")).toBeNull();
  });
});

describe("memoInstruction", () => {
  it("targets the memo program with the signer as a read-only signer", () => {
    const signer = Keypair.generate().publicKey;
    const instruction = memoInstruction("hello", signer);
    expect(instruction.programId.equals(MEMO_PROGRAM_ID)).toBe(true);
    expect(instruction.keys).toEqual([{ pubkey: signer, isSigner: true, isWritable: false }]);
    expect(instruction.data.toString("utf8")).toBe("hello");
  });

  it("rejects an oversized memo", () => {
    expect(() => memoInstruction("x".repeat(MAX_MEMO_BYTES + 1), Keypair.generate().publicKey)).toThrow(RangeError);
  });
});
