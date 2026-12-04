import {
  ComputeBudgetProgram,
  Keypair,
  PublicKey,
  SystemProgram,
  TransactionInstruction,
  TransactionMessage,
  VersionedTransaction,
} from "@solana/web3.js";
import { describe, expect, it } from "vitest";
import orders from "./__fixtures__/jupiter-orders.json";
import { ALLOWED_PROGRAMS, inspectOrderTransaction, MAX_TAKER_SOL_TRANSFER_LAMPORTS } from "./inspect";

const TOKEN = new PublicKey("TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA");
const TOKEN_2022 = new PublicKey("TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb");
const JUP6 = new PublicKey("JUP6LkbZbjS1jKKwapdHNy74zcZ3tLUZoi5QNyVTaV4");
const BLOCKHASH = "11111111111111111111111111111111";

function decode(base64: string): VersionedTransaction {
  return VersionedTransaction.deserialize(Buffer.from(base64, "base64"));
}

function build(payer: PublicKey, instructions: TransactionInstruction[]): VersionedTransaction {
  return new VersionedTransaction(new TransactionMessage({ payerKey: payer, recentBlockhash: BLOCKHASH, instructions }).compileToV0Message());
}

function fixture(label: string) {
  const order = orders.find((entry) => entry.label === label);
  if (!order) throw new Error(`missing fixture ${label}`);
  return { ...order, tx: decode(order.transaction) };
}

function swapIx(user: PublicKey): TransactionInstruction {
  return new TransactionInstruction({ programId: JUP6, keys: [{ pubkey: user, isSigner: true, isWritable: true }], data: Buffer.from([1, 2, 3]) });
}

function approveIx(program: PublicKey, account: PublicKey, delegate: PublicKey, owner: PublicKey): TransactionInstruction {
  const data = Buffer.alloc(9);
  data[0] = 4;
  data.writeBigUInt64LE(2n ** 64n - 1n, 1);
  return new TransactionInstruction({
    programId: program,
    keys: [
      { pubkey: account, isSigner: false, isWritable: true },
      { pubkey: delegate, isSigner: false, isWritable: false },
      { pubkey: owner, isSigner: true, isWritable: false },
    ],
    data,
  });
}

describe("inspectOrderTransaction with real Jupiter orders", () => {
  it("covers metis, okx and jupiterz routes, including gasless orders", () => {
    expect(new Set(orders.map((order) => order.router))).toEqual(new Set(["metis", "okx", "jupiterz"]));
    expect(orders.some((order) => order.gasless)).toBe(true);
  });

  it.each(orders.map((order) => [order.label, order] as const))("accepts %s", (_label, order) => {
    expect(inspectOrderTransaction(decode(order.transaction), order.taker)).toEqual({ ok: true });
  });

  it("accepts a gasless order whose fee payer is not the taker", () => {
    const { tx, taker } = fixture("buy-NVDAX-40000");
    expect(tx.message.staticAccountKeys[0].toBase58()).not.toBe(taker);
    expect(inspectOrderTransaction(tx, taker).ok).toBe(true);
  });

  it("rejects a real order for a different wallet", () => {
    const { tx } = fixture("sell-NVDA_BACKPACK-1of100");
    expect(inspectOrderTransaction(tx, Keypair.generate().publicKey.toBase58())).toEqual({ ok: false, reason: "taker is not a required signer" });
  });

  it("rejects a real order with an extra Approve appended", () => {
    const { tx, taker } = fixture("buy-PAXG-50");
    const keys = tx.message.staticAccountKeys.map((key) => key.toBase58());
    const tokenIndex = keys.indexOf(TOKEN.toBase58());
    const takerIndex = keys.indexOf(taker);
    expect(tokenIndex).toBeGreaterThan(0);
    const data = new Uint8Array(9);
    data[0] = 4;
    tx.message.compiledInstructions.push({ programIdIndex: tokenIndex, accountKeyIndexes: [takerIndex + 1, 0, takerIndex], data });
    expect(inspectOrderTransaction(tx, taker)).toMatchObject({ ok: false });
  });

  it("rejects a real order whose wrapped SOL close is redirected", () => {
    const { tx, taker } = fixture("buy-PAXG-50");
    const close = tx.message.compiledInstructions.find((ix) => tx.message.staticAccountKeys[ix.programIdIndex].equals(TOKEN));
    expect(close).toBeDefined();
    close!.accountKeyIndexes[1] = tx.message.staticAccountKeys.length - 1;
    expect(inspectOrderTransaction(tx, taker)).toMatchObject({ ok: false });
  });

  it("rejects a real order whose swap program is swapped for an unknown one", () => {
    const { tx, taker } = fixture("buy-NVDAX-50");
    const swap = tx.message.compiledInstructions.find((ix) => tx.message.staticAccountKeys[ix.programIdIndex].equals(JUP6));
    expect(swap).toBeDefined();
    tx.message.staticAccountKeys[swap!.programIdIndex] = Keypair.generate().publicKey;
    expect(inspectOrderTransaction(tx, taker)).toMatchObject({ ok: false });
  });
});

describe("inspectOrderTransaction with crafted transactions", () => {
  const user = Keypair.generate().publicKey;
  const attacker = Keypair.generate().publicKey;

  it("rejects a 10 SOL drain to another wallet", () => {
    const tx = build(user, [SystemProgram.transfer({ fromPubkey: user, toPubkey: attacker, lamports: 10_000_000_000 })]);
    expect(inspectOrderTransaction(tx, user.toBase58())).toEqual({ ok: false, reason: "moves too much SOL out of the taker wallet" });
  });

  it("rejects small transfers that add up past the cap", () => {
    const each = Number(MAX_TAKER_SOL_TRANSFER_LAMPORTS / 2n) + 1;
    const tx = build(user, [
      SystemProgram.transfer({ fromPubkey: user, toPubkey: attacker, lamports: each }),
      SystemProgram.transfer({ fromPubkey: user, toPubkey: attacker, lamports: each }),
    ]);
    expect(inspectOrderTransaction(tx, user.toBase58()).ok).toBe(false);
  });

  it("allows a transfer within the cap", () => {
    const tx = build(user, [swapIx(user), SystemProgram.transfer({ fromPubkey: user, toPubkey: attacker, lamports: 2_039_280 })]);
    expect(inspectOrderTransaction(tx, user.toBase58())).toEqual({ ok: true });
  });

  it("rejects other System Program instructions", () => {
    const tx = build(user, [SystemProgram.assign({ accountPubkey: user, programId: attacker })]);
    expect(inspectOrderTransaction(tx, user.toBase58()).ok).toBe(false);
  });

  it.each([
    ["Token", TOKEN],
    ["Token-2022", TOKEN_2022],
  ])("rejects an Approve through %s", (_name, program) => {
    const tx = build(user, [swapIx(user), approveIx(program, Keypair.generate().publicKey, attacker, user)]);
    expect(inspectOrderTransaction(tx, user.toBase58()).ok).toBe(false);
  });

  it("rejects SetAuthority and closing a non wrapped SOL account", () => {
    const account = Keypair.generate().publicKey;
    const setAuthority = new TransactionInstruction({
      programId: TOKEN,
      keys: [
        { pubkey: account, isSigner: false, isWritable: true },
        { pubkey: user, isSigner: true, isWritable: false },
      ],
      data: Buffer.from([6, 2, 1, ...attacker.toBytes()]),
    });
    const close = new TransactionInstruction({
      programId: TOKEN,
      keys: [
        { pubkey: account, isSigner: false, isWritable: true },
        { pubkey: user, isSigner: false, isWritable: true },
        { pubkey: user, isSigner: true, isWritable: false },
      ],
      data: Buffer.from([9]),
    });
    expect(inspectOrderTransaction(build(user, [setAuthority]), user.toBase58()).ok).toBe(false);
    expect(inspectOrderTransaction(build(user, [close]), user.toBase58()).ok).toBe(false);
  });

  it("rejects an unknown program", () => {
    const unknown = new TransactionInstruction({ programId: Keypair.generate().publicKey, keys: [], data: Buffer.from([0]) });
    expect(inspectOrderTransaction(build(user, [unknown]), user.toBase58()).ok).toBe(false);
  });

  it("rejects a transaction where the user is not a required signer", () => {
    const payer = Keypair.generate().publicKey;
    const ix = new TransactionInstruction({ programId: JUP6, keys: [{ pubkey: user, isSigner: false, isWritable: true }], data: Buffer.from([1]) });
    expect(inspectOrderTransaction(build(payer, [ix]), user.toBase58())).toEqual({ ok: false, reason: "taker is not a required signer" });
  });

  it("rejects a priority fee that drains the fee payer", () => {
    const tx = build(user, [
      ComputeBudgetProgram.setComputeUnitLimit({ units: 1_400_000 }),
      ComputeBudgetProgram.setComputeUnitPrice({ microLamports: 10_000_000_000 }),
      swapIx(user),
    ]);
    expect(inspectOrderTransaction(tx, user.toBase58())).toEqual({ ok: false, reason: "priority fee is too high" });
  });

  it("allowlists only programs seen in real orders", () => {
    const seen = new Set(
      orders.flatMap((order) => {
        const tx = decode(order.transaction);
        return tx.message.compiledInstructions.map((ix) => tx.message.staticAccountKeys[ix.programIdIndex].toBase58());
      }),
    );
    for (const program of ALLOWED_PROGRAMS) {
      if (program !== SystemProgram.programId.toBase58()) expect(seen.has(program), program).toBe(true);
    }
  });
});
