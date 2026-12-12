import { describe, expect, it } from "vitest";
import { heliusApiKey, heliusWebhookSecret, PUBLIC_SOLANA_RPC_URL, solanaRpcUrl } from "./env";

const KEY = "00000000-1111-2222-3333-444444444444";

describe("helius env accessors", () => {
  it("prefers SOLANA_RPC_URL, then Helius, then the public RPC", () => {
    expect(solanaRpcUrl({ SOLANA_RPC_URL: "https://rpc.example", HELIUS_API_KEY: KEY })).toBe("https://rpc.example");
    expect(solanaRpcUrl({ HELIUS_API_KEY: KEY })).toBe(`https://mainnet.helius-rpc.com/?api-key=${KEY}`);
    expect(solanaRpcUrl({ SOLANA_RPC_URL: " ", HELIUS_API_KEY: "" })).toBe(PUBLIC_SOLANA_RPC_URL);
    expect(solanaRpcUrl({})).toBe(PUBLIC_SOLANA_RPC_URL);
  });

  it("only accepts well-formed keys and webhook secrets", () => {
    expect(heliusApiKey({ HELIUS_API_KEY: ` ${KEY} ` })).toBe(KEY);
    expect(heliusApiKey({ HELIUS_API_KEY: "short" })).toBeNull();
    expect(heliusApiKey({ HELIUS_API_KEY: `${KEY}&x=1` })).toBeNull();
    expect(heliusWebhookSecret({ HELIUS_WEBHOOK_SECRET: "a".repeat(32) })).toBe("a".repeat(32));
    expect(heliusWebhookSecret({ HELIUS_WEBHOOK_SECRET: "a".repeat(31) })).toBeNull();
    expect(heliusWebhookSecret({ HELIUS_WEBHOOK_SECRET: `${"a".repeat(32)} b` })).toBeNull();
    expect(heliusWebhookSecret({})).toBeNull();
  });
});
