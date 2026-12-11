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
import { ALLOWED_PROGRAMS, type ExpectedSwap, inspectOrderTransaction, MAX_ATA_CREATES, MAX_TAKER_SOL_TRANSFER_LAMPORTS } from "./inspect";

const TOKEN = new PublicKey("TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA");
const TOKEN_2022 = new PublicKey("TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb");
const ATA_PROGRAM = new PublicKey("ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL");
const JUP6 = new PublicKey("JUP6LkbZbjS1jKKwapdHNy74zcZ3tLUZoi5QNyVTaV4");
const USDC = new PublicKey("EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v");
const BLOCKHASH = "11111111111111111111111111111111";

function decode(base64: string): VersionedTransaction {
  return VersionedTransaction.deserialize(Buffer.from(base64, "base64"));
}

function build(payer: PublicKey, instructions: TransactionInstruction[]): VersionedTransaction {
  return new VersionedTransaction(new TransactionMessage({ payerKey: payer, recentBlockhash: BLOCKHASH, instructions }).compileToV0Message());
}

function ata(owner: PublicKey, mint: PublicKey, program: PublicKey = TOKEN): PublicKey {
  return PublicKey.findProgramAddressSync([owner.toBuffer(), program.toBuffer(), mint.toBuffer()], ATA_PROGRAM)[0];
}

function fixture(label: string) {
  const order = orders.find((entry) => entry.label === label);
  if (!order) throw new Error(`missing fixture ${label}`);
  return { ...order, tx: decode(order.transaction), expected: { inputMint: order.inputMint, outputMint: order.outputMint } };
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

function createAtaIx(funder: PublicKey, account: PublicKey, wallet: PublicKey, mint: PublicKey, program: PublicKey = TOKEN): TransactionInstruction {
  return new TransactionInstruction({
    programId: ATA_PROGRAM,
    keys: [
      { pubkey: funder, isSigner: true, isWritable: true },
      { pubkey: account, isSigner: false, isWritable: true },
      { pubkey: wallet, isSigner: false, isWritable: false },
      { pubkey: mint, isSigner: false, isWritable: false },
      { pubkey: SystemProgram.programId, isSigner: false, isWritable: false },
      { pubkey: program, isSigner: false, isWritable: false },
    ],
    data: Buffer.from([1]),
  });
}

describe("inspectOrderTransaction with real Jupiter orders", () => {
  it("covers metis, okx and jupiterz routes, including gasless orders", () => {
    expect(new Set(orders.map((order) => order.router))).toEqual(new Set(["metis", "okx", "jupiterz"]));
    expect(orders.some((order) => order.gasless)).toBe(true);
  });

  it.each(orders.map((order) => [order.label, order] as const))("accepts %s", (_label, order) => {
    expect(inspectOrderTransaction(decode(order.transaction), order.taker, { inputMint: order.inputMint, outputMint: order.outputMint })).toEqual({ ok: true });
  });

  it("accepts a gasless order whose fee payer is not the taker", () => {
    const { tx, taker, expected } = fixture("buy-NVDAX-40000");
    expect(tx.message.staticAccountKeys[0].toBase58()).not.toBe(taker);
    expect(inspectOrderTransaction(tx, taker, expected).ok).toBe(true);
  });

  it("rejects a real order for a different wallet", () => {
    const { tx, expected } = fixture("sell-NVDA_BACKPACK-1of100");
    expect(inspectOrderTransaction(tx, Keypair.generate().publicKey.toBase58(), expected)).toEqual({ ok: false, reason: "taker is not a required signer" });
  });

  it("rejects a real order checked against a different requested mint", () => {
    const { tx, taker, expected } = fixture("buy-NVDAX-50");
    expect(inspectOrderTransaction(tx, taker, { ...expected, outputMint: Keypair.generate().publicKey.toBase58() })).toMatchObject({ ok: false });
  });

  it("rejects a real order with an extra Approve appended", () => {
    const { tx, taker, expected } = fixture("buy-PAXG-50");
    const keys = tx.message.staticAccountKeys.map((key) => key.toBase58());
    const tokenIndex = keys.indexOf(TOKEN.toBase58());
    const takerIndex = keys.indexOf(taker);
    expect(tokenIndex).toBeGreaterThan(0);
    const data = new Uint8Array(9);
    data[0] = 4;
    tx.message.compiledInstructions.push({ programIdIndex: tokenIndex, accountKeyIndexes: [takerIndex + 1, 0, takerIndex], data });
    expect(inspectOrderTransaction(tx, taker, expected)).toMatchObject({ ok: false });
  });

  it("rejects a real order whose wrapped SOL close is redirected", () => {
    const { tx, taker, expected } = fixture("buy-PAXG-50");
    const close = tx.message.compiledInstructions.find((ix) => tx.message.staticAccountKeys[ix.programIdIndex].equals(TOKEN));
    expect(close).toBeDefined();
    close!.accountKeyIndexes[1] = tx.message.staticAccountKeys.length - 1;
    expect(inspectOrderTransaction(tx, taker, expected)).toMatchObject({ ok: false });
  });

  it("rejects a real order whose swap program is swapped for an unknown one", () => {
    const { tx, taker, expected } = fixture("buy-NVDAX-50");
    const swap = tx.message.compiledInstructions.find((ix) => tx.message.staticAccountKeys[ix.programIdIndex].equals(JUP6));
    expect(swap).toBeDefined();
    tx.message.staticAccountKeys[swap!.programIdIndex] = Keypair.generate().publicKey;
    expect(inspectOrderTransaction(tx, taker, expected)).toMatchObject({ ok: false });
  });
});

describe("inspectOrderTransaction with crafted transactions", () => {
  const user = Keypair.generate().publicKey;
  const attacker = Keypair.generate().publicKey;
  const outputMint = Keypair.generate().publicKey;
  const expected: ExpectedSwap = { inputMint: USDC.toBase58(), outputMint: outputMint.toBase58() };
  const check = (tx: VersionedTransaction, taker: PublicKey = user) => inspectOrderTransaction(tx, taker.toBase58(), expected);

  function swapIx(owner: PublicKey = user): TransactionInstruction {
    return new TransactionInstruction({
      programId: JUP6,
      keys: [
        { pubkey: owner, isSigner: true, isWritable: true },
        { pubkey: ata(owner, USDC), isSigner: false, isWritable: true },
        { pubkey: ata(owner, outputMint), isSigner: false, isWritable: true },
      ],
      data: Buffer.from([1, 2, 3]),
    });
  }

  const withSwap = (instructions: TransactionInstruction[]) => build(user, [swapIx(), ...instructions]);

  it("accepts a plain swap that touches the user's accounts for both mints", () => {
    expect(check(withSwap([]))).toEqual({ ok: true });
  });

  it("rejects a transaction that never touches the user's account for the requested mint", () => {
    const ix = new TransactionInstruction({ programId: JUP6, keys: [{ pubkey: user, isSigner: true, isWritable: true }, { pubkey: ata(user, USDC), isSigner: false, isWritable: true }], data: Buffer.from([1]) });
    expect(check(build(user, [ix]))).toEqual({ ok: false, reason: "transaction does not touch the taker's accounts for the requested mints" });
  });

  it("rejects a 10 SOL drain to another wallet", () => {
    expect(check(withSwap([SystemProgram.transfer({ fromPubkey: user, toPubkey: attacker, lamports: 10_000_000_000 })]))).toEqual({
      ok: false,
      reason: "moves too much SOL out of the taker wallet",
    });
  });

  it("rejects small transfers that add up past the cap", () => {
    const each = Number(MAX_TAKER_SOL_TRANSFER_LAMPORTS / 2n) + 1;
    const tx = withSwap([
      SystemProgram.transfer({ fromPubkey: user, toPubkey: attacker, lamports: each }),
      SystemProgram.transfer({ fromPubkey: user, toPubkey: attacker, lamports: each }),
    ]);
    expect(check(tx).ok).toBe(false);
  });

  it("allows a transfer within the cap", () => {
    expect(check(withSwap([SystemProgram.transfer({ fromPubkey: user, toPubkey: attacker, lamports: 2_039_280 })]))).toEqual({ ok: true });
  });

  it("rejects other System Program instructions", () => {
    expect(check(withSwap([SystemProgram.assign({ accountPubkey: user, programId: attacker })])).ok).toBe(false);
  });

  it.each([
    ["Token", TOKEN],
    ["Token-2022", TOKEN_2022],
  ])("rejects an Approve through %s", (_name, program) => {
    expect(check(withSwap([approveIx(program, ata(user, USDC), attacker, user)])).ok).toBe(false);
  });

  it("rejects SetAuthority and closing a non wrapped SOL account", () => {
    const account = ata(user, USDC);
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
    expect(check(withSwap([setAuthority])).ok).toBe(false);
    expect(check(withSwap([close])).ok).toBe(false);
  });

  it("rejects an unknown program", () => {
    expect(check(withSwap([new TransactionInstruction({ programId: Keypair.generate().publicKey, keys: [], data: Buffer.from([0]) })])).ok).toBe(false);
  });

  it("rejects a transaction where the user is not a required signer", () => {
    const payer = Keypair.generate().publicKey;
    const ix = new TransactionInstruction({ programId: JUP6, keys: [{ pubkey: user, isSigner: false, isWritable: true }], data: Buffer.from([1]) });
    expect(check(build(payer, [ix]))).toEqual({ ok: false, reason: "taker is not a required signer" });
  });

  it("rejects a priority fee that drains the fee payer", () => {
    const tx = withSwap([ComputeBudgetProgram.setComputeUnitLimit({ units: 1_400_000 }), ComputeBudgetProgram.setComputeUnitPrice({ microLamports: 10_000_000_000 })]);
    expect(check(tx)).toEqual({ ok: false, reason: "priority fee is too high" });
  });

  it("rejects duplicate compute budget instructions", () => {
    const tx = withSwap([ComputeBudgetProgram.setComputeUnitPrice({ microLamports: 1 }), ComputeBudgetProgram.setComputeUnitPrice({ microLamports: 2 })]);
    expect(check(tx)).toEqual({ ok: false, reason: "duplicate compute budget instruction" });
  });

  it("accepts creating the user's own accounts, including for an intermediate routing mint", () => {
    const intermediate = Keypair.generate().publicKey;
    expect(check(withSwap([createAtaIx(user, ata(user, outputMint), user, outputMint)]))).toEqual({ ok: true });
    expect(check(withSwap([createAtaIx(user, ata(user, outputMint, TOKEN_2022), user, outputMint, TOKEN_2022)]))).toEqual({ ok: true });
    expect(check(withSwap([createAtaIx(user, ata(user, intermediate), user, intermediate)]))).toEqual({ ok: true });
  });

  it("rejects account creations paid for or owned by another wallet", () => {
    const randomMint = Keypair.generate().publicKey;
    expect(check(withSwap([createAtaIx(user, ata(attacker, randomMint), attacker, randomMint)]))).toEqual({
      ok: false,
      reason: "token account creation paid for or owned by another wallet",
    });
    expect(check(withSwap([createAtaIx(attacker, ata(user, outputMint), user, outputMint)]))).toMatchObject({ ok: false });
  });

  it("tags an account the taker owns but another wallet funds, so the refusal can be explained", () => {
    expect(check(withSwap([createAtaIx(attacker, ata(user, outputMint), user, outputMint)]))).toEqual({
      ok: false,
      reason: "token account creation paid for or owned by another wallet",
      code: "sponsored_account",
    });
  });

  it(`rejects more than ${MAX_ATA_CREATES} account creations`, () => {
    const creates = Array.from({ length: MAX_ATA_CREATES + 1 }, () => createAtaIx(user, ata(user, outputMint), user, outputMint));
    expect(check(withSwap(creates))).toEqual({ ok: false, reason: "too many token account creations" });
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
