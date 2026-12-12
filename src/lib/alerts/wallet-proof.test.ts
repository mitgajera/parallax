import { generateKeyPairSync, sign } from "node:crypto";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { connectTestDb } from "@/lib/db/test-db";
import { base58Encode } from "@/lib/sources/solana/base58";
import { createIpRateLimiter } from "@/lib/trade/rate-limit";
import { handleSetupStatus, handleWalletChallenge, handleWalletVerify, type PersonalDeps } from "./personal-server";
import { proofMessage, verifyWalletSignature, WALLET_PROOF_TTL_MS } from "./wallet-proof";

const NOW = Date.parse("2026-12-09T16:00:00Z");
const ALICE = "did:privy:alice0000000000000000001";
const BOB = "did:privy:bob00000000000000000002";
const CHAT = 5_123_456_789;
const SECRET = "s".repeat(40);

function keypair() {
  const { publicKey, privateKey } = generateKeyPairSync("ed25519");
  const raw = publicKey.export({ format: "der", type: "spki" }).subarray(-32);
  return { address: base58Encode(raw), signText: (text: string) => sign(null, Buffer.from(text, "utf8"), privateKey) };
}

describe("verifyWalletSignature", () => {
  const wallet = keypair();
  const message = proofMessage({ domain: "parallax.example", wallet: wallet.address, chatId: CHAT, account: ALICE, nonce: "n".repeat(43), issuedAt: NOW, expiresAt: NOW + 1 });

  it("accepts the wallet's own signature over the exact message", () => {
    expect(message).toContain("parallax.example wants you to verify this wallet for Parallax trade alerts.");
    expect(message).toContain(`Wallet: ${wallet.address}`);
    expect(message).toContain(`Telegram chat: ${CHAT}`);
    expect(verifyWalletSignature(wallet.address, message, wallet.signText(message))).toBe(true);
  });

  it("rejects another key, another message and malformed input", () => {
    const other = keypair();
    expect(verifyWalletSignature(wallet.address, message, other.signText(message))).toBe(false);
    expect(verifyWalletSignature(wallet.address, `${message} `, wallet.signText(message))).toBe(false);
    expect(verifyWalletSignature(wallet.address, message, wallet.signText(message).subarray(1))).toBe(false);
    expect(verifyWalletSignature("0OIl", message, wallet.signText(message))).toBe(false);
    expect(verifyWalletSignature("1111", message, wallet.signText(message))).toBe(false);
  });
});

const db = await connectTestDb("test_wallet_proof");

describe.runIf(db)("wallet ownership proof (requires local Postgres: pnpm db:up)", () => {
  const conn = db!;
  let clock = NOW;
  let n = 0;
  const deps = (overrides: Partial<PersonalDeps> = {}): PersonalDeps => ({
    db: conn,
    config: { botToken: "123456:ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghi", botUsername: "ParallaxAlertsBot", webhookSecret: SECRET, siteUrl: "https://parallax.example" },
    companies: new Map(),
    limiter: createIpRateLimiter({ capacity: 1000, refillPerMinute: 1000 }),
    confirmLimiter: createIpRateLimiter({ capacity: 1000, refillPerMinute: 1000 }),
    verify: async (token) => (token === "alice.t.s" ? ALICE : token === "bob.t.s" ? BOB : null),
    telegram: null,
    now: () => clock,
    token: () => `${"t".repeat(40)}${String(n++).padStart(3, "0")}`,
    ...overrides,
  });
  const post = (path: string, user: string, body: unknown) =>
    new Request(`http://localhost/api/alerts/personal/wallet/${path}`, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${user}.t.s` },
      body: JSON.stringify(body),
    });
  const challenge = async (d: PersonalDeps, wallet: string, user = "alice") => {
    const response = await handleWalletChallenge(post("challenge", user, { wallet }), d);
    return { status: response.status, body: (await response.json()) as { nonce: string; message: string; expiresAt: number; error?: string } };
  };
  const verify = (d: PersonalDeps, nonce: string, signature: Buffer, user = "alice") =>
    handleWalletVerify(post("verify", user, { nonce, signature: signature.toString("base64") }), d);

  beforeEach(async () => {
    await conn`TRUNCATE alert_setups, alert_follows, alert_chats, wallet_proofs`;
    await conn`INSERT INTO alert_chats (chat_id, privy_user_id, wallet) VALUES (${CHAT}, ${ALICE}, NULL)`;
    clock = NOW;
  });
  afterAll(() => conn.end({ timeout: 5 }));

  it("verifies a signed challenge, links the wallet, reports it and asks for a sync", async () => {
    const wallet = keypair();
    const walletsChanged = vi.fn();
    const d = deps({ walletsChanged });
    const issued = await challenge(d, wallet.address);
    expect(issued.status).toBe(200);
    expect(issued.body.expiresAt).toBe(NOW + WALLET_PROOF_TTL_MS);
    expect(issued.body.message).toContain(`Account: ${ALICE}`);
    expect(issued.body.message).toContain(`Nonce: ${issued.body.nonce}`);
    const response = await verify(d, issued.body.nonce, wallet.signText(issued.body.message));
    expect(response.status).toBe(200);
    expect(walletsChanged).toHaveBeenCalledTimes(1);
    expect(await conn`SELECT wallet, verified_wallet FROM alert_chats`).toEqual([{ wallet: wallet.address, verified_wallet: wallet.address }]);
    const status = await (await handleSetupStatus(new Request("http://localhost/api/alerts/personal", { headers: { authorization: "Bearer alice.t.s" } }), d)).json();
    expect(status).toMatchObject({ status: "linked", walletVerified: true });
  });

  it("rejects a wrong key or a tampered message and burns the nonce", async () => {
    const wallet = keypair();
    const d = deps();
    const first = await challenge(d, wallet.address);
    const wrongKey = await verify(d, first.body.nonce, keypair().signText(first.body.message));
    expect(wrongKey.status).toBe(400);
    expect((await verify(d, first.body.nonce, wallet.signText(first.body.message))).status).toBe(404);
    const second = await challenge(d, wallet.address);
    expect((await verify(d, second.body.nonce, wallet.signText(second.body.message.replace(String(CHAT), "1")))).status).toBe(400);
    expect(await conn`SELECT verified_wallet FROM alert_chats`).toEqual([{ verified_wallet: null }]);
  });

  it("refuses a reused nonce, an expired one, another account's nonce and accounts without Telegram", async () => {
    const wallet = keypair();
    const d = deps();
    const issued = await challenge(d, wallet.address);
    const signature = wallet.signText(issued.body.message);
    expect((await verify(d, issued.body.nonce, signature, "bob")).status).toBe(404);
    expect((await verify(d, issued.body.nonce, signature)).status).toBe(200);
    expect((await verify(d, issued.body.nonce, signature)).status).toBe(404);

    const late = await challenge(d, wallet.address);
    clock = NOW + WALLET_PROOF_TTL_MS + 1;
    expect((await verify(d, late.body.nonce, wallet.signText(late.body.message))).status).toBe(410);

    expect((await challenge(d, wallet.address, "bob")).status).toBe(409);
    expect((await challenge(d, "not-a-wallet")).status).toBe(400);
    expect((await handleWalletChallenge(post("challenge", "nobody", { wallet: wallet.address }), d)).status).toBe(401);
  });

  it("keeps only the latest challenge per account", async () => {
    const wallet = keypair();
    const d = deps();
    const old = await challenge(d, wallet.address);
    await challenge(d, wallet.address);
    expect((await verify(d, old.body.nonce, wallet.signText(old.body.message))).status).toBe(404);
    expect(await conn`SELECT count(*)::int AS n FROM wallet_proofs`).toEqual([{ n: 1 }]);
  });
});
