import { describe, expect, it, vi } from "vitest";
import { base58Encode } from "@/lib/sources/solana/base58";
import { readCreation, readCreations, SIGNATURE_PAGE_LIMIT } from "./creation";
import { createHeliusRpc } from "./rpc";

const KEY = "test-key-0000-0000-0000";
const TOKEN_2022 = "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb";
const SYSTEM = "11111111111111111111111111111111";
const key = (n: number) => base58Encode(new Uint8Array(32).fill(n));
const sig = (n: number) => base58Encode(new Uint8Array(64).fill(n));
const [MINT, OTHER_MINT, CREATOR, ATTACKER, ISSUER_PROGRAM] = [1, 2, 3, 4, 5].map(key);

const init = (mint: string, type = "initializeMint2", programId = TOKEN_2022) => ({
  programId,
  parsed: { type, info: { mint, decimals: 8, mintAuthority: CREATOR } },
});
function tx(options: { signers?: string[]; outer?: unknown[]; inner?: unknown[]; err?: unknown } = {}) {
  const signers = options.signers ?? [CREATOR, MINT];
  return {
    slot: 1,
    transaction: {
      signatures: [sig(9)],
      message: {
        accountKeys: [...signers.map((pubkey) => ({ pubkey, signer: true, writable: true })), { pubkey: SYSTEM, signer: false, writable: false }],
        instructions: options.outer ?? [{ programId: SYSTEM, parsed: { type: "createAccount", info: { newAccount: MINT } } }, init(MINT)],
      },
    },
    meta: { err: options.err ?? null, innerInstructions: options.inner ? [{ index: 0, instructions: options.inner }] : [] },
  };
}

function fakeRpc(handler: (method: string, params: unknown[]) => unknown) {
  const methods: string[] = [];
  const fetchImpl = vi.fn(async (_url: string | URL | Request, init?: RequestInit) => {
    const body = JSON.parse(String(init?.body)) as { method: string; params: unknown[] };
    methods.push(body.method);
    const result = handler(body.method, body.params);
    return result instanceof Response ? result : Response.json({ jsonrpc: "2.0", id: 1, result });
  });
  return { rpc: createHeliusRpc({ apiKey: KEY, fetchImpl, sleep: async () => undefined }), methods };
}
const oldestFirst = (transaction: unknown) => fakeRpc(() => ({ data: transaction ? [transaction] : [] }));

describe("readCreation", () => {
  it("proves the creation and returns its signers, asking for the oldest successful transaction", async () => {
    let params: unknown[] = [];
    const { rpc } = fakeRpc((_method, p) => {
      params = p;
      return { data: [tx()] };
    });
    expect(await readCreation(rpc, MINT)).toEqual({ ok: true, signature: sig(9), signers: [CREATOR, MINT] });
    expect(params[0]).toBe(MINT);
    expect(params[1]).toMatchObject({ sortOrder: "asc", limit: 1, filters: { status: "succeeded" }, encoding: "jsonParsed" });
  });

  it("finds an initialization made through an issuer program's inner instruction", async () => {
    const transaction = tx({ outer: [{ programId: ISSUER_PROGRAM }], inner: [init(MINT, "initializeMint")] });
    expect(await readCreation(oldestFirst(transaction).rpc, MINT)).toMatchObject({ ok: true, signers: [CREATOR, MINT] });
  });

  it("returns the real signers so a wrong signer cannot pass", async () => {
    expect(await readCreation(oldestFirst(tx({ signers: [ATTACKER, MINT] })).rpc, MINT)).toMatchObject({ ok: true, signers: [ATTACKER, MINT] });
  });

  it("fails closed when the earliest transaction has no mint initialization", async () => {
    const transfer = tx({ outer: [{ programId: SYSTEM, parsed: { type: "transfer", info: { destination: MINT } } }] });
    expect(await readCreation(oldestFirst(transfer).rpc, MINT)).toEqual({ ok: false, reason: "earliest transaction does not initialize a mint" });
  });

  it("fails closed when the earliest transaction initializes a different mint", async () => {
    expect(await readCreation(oldestFirst(tx({ outer: [init(OTHER_MINT)] })).rpc, MINT)).toEqual({
      ok: false,
      reason: "earliest transaction initializes a different mint",
    });
  });

  it("ignores initializations that a non-token program claims to make", async () => {
    expect(await readCreation(oldestFirst(tx({ outer: [init(MINT, "initializeMint", ISSUER_PROGRAM)] })).rpc, MINT)).toMatchObject({ ok: false });
  });

  it("fails closed when no transaction or a failed one comes back", async () => {
    expect(await readCreation(oldestFirst(null).rpc, MINT)).toEqual({ ok: false, reason: "creation transaction not found" });
    expect(await readCreation(oldestFirst(tx({ err: { InstructionError: [0, "Custom"] } })).rpc, MINT)).toEqual({ ok: false, reason: "earliest transaction failed" });
  });

  it("falls back to paging signatures backwards and fetching the oldest successful one", async () => {
    const pages = [
      Array.from({ length: SIGNATURE_PAGE_LIMIT }, (_, i) => ({ signature: sig(10 + (i % 40)), err: null })),
      [
        { signature: sig(60), err: null },
        { signature: sig(61), err: { InstructionError: [0, "x"] } },
      ],
    ];
    let page = 0;
    let fetched: unknown = null;
    const { rpc, methods } = fakeRpc((method, params) => {
      if (method === "getTransactionsForAddress") return Response.json({ error: { code: -32601, message: "Method not found" } });
      if (method === "getSignaturesForAddress") return pages[page++];
      fetched = params[0];
      return tx();
    });
    expect(await readCreation(rpc, MINT)).toMatchObject({ ok: true });
    expect(methods).toEqual(["getTransactionsForAddress", "getSignaturesForAddress", "getSignaturesForAddress", "getTransaction"]);
    expect(fetched).toBe(sig(60));
  });

  it("also falls back when the plan does not offer the oldest-first method over HTTP", async () => {
    const { rpc, methods } = fakeRpc((method) => {
      if (method === "getTransactionsForAddress") return new Response("", { status: 403 });
      if (method === "getSignaturesForAddress") return [{ signature: sig(60), err: null }];
      return tx();
    });
    expect(await readCreation(rpc, MINT)).toMatchObject({ ok: true });
    expect(methods).toEqual(["getTransactionsForAddress", "getSignaturesForAddress", "getTransaction"]);
  });

  it("fails closed when the creation is not reached within the signature page bound", async () => {
    const full = Array.from({ length: SIGNATURE_PAGE_LIMIT }, () => ({ signature: sig(10), err: null }));
    const { rpc, methods } = fakeRpc((method) =>
      method === "getTransactionsForAddress" ? Response.json({ error: { code: -32601 } }) : full,
    );
    expect(await readCreation(rpc, MINT, 2)).toEqual({ ok: false, reason: "creation transaction not found within bounds" });
    expect(methods.filter((m) => m === "getSignaturesForAddress")).toHaveLength(2);
  });

  it("retries 429 responses and reports budget exhaustion and invalid mints as failures", async () => {
    let n = 0;
    const flaky = fakeRpc(() => (++n === 1 ? new Response("", { status: 429 }) : { data: [tx()] }));
    expect(await readCreation(flaky.rpc, MINT)).toMatchObject({ ok: true });
    expect(flaky.rpc.stats().retries).toBe(1);
    const capped = createHeliusRpc({ apiKey: KEY, maxCalls: 0, fetchImpl: vi.fn() });
    expect(await readCreation(capped, MINT)).toEqual({ ok: false, reason: "Helius call budget exhausted" });
    expect(await readCreation(capped, "bad")).toEqual({ ok: false, reason: "invalid mint address" });
  });

  it("never throws and never leaks the key for upstream failures", async () => {
    const down = fakeRpc(() => new Response(KEY, { status: 503 }));
    const result = await readCreations(down.rpc, [MINT, MINT]);
    expect(result.size).toBe(1);
    expect(result.get(MINT)).toMatchObject({ ok: false });
    expect(JSON.stringify([...result])).not.toContain(KEY);
  });
});
