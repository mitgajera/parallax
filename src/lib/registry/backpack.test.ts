import { describe, expect, it } from "vitest";
import { listBackpackStocks } from "./backpack";

const AXP = "AXPgyGSi8MQSYxVZ9pUbGfE7k5pJwAyEtbPXQ7v332Bp";
const solana = (contractAddress: string | null, enabled = true) => [
  { blockchain: "Solana", contractAddress, depositEnabled: enabled, withdrawEnabled: enabled },
];

describe("listBackpackStocks", () => {
  it("keeps transferable US stock mints and drops everything else", async () => {
    const body = [
      { symbol: "AXP.US", displayName: "American Express Company", tokens: solana(AXP) },
      { symbol: "BRK.B.US", displayName: "Berkshire Hathaway", tokens: solana("BRKyxuqqxN4ZdGZ5JfQeP4uUCovKy71zqhLDFC3JXFNk") },
      { symbol: "WBD.US", displayName: "Warner Bros", tokens: solana("4oquU2Jyw8FWjyfYCqshnQctPmVwDs3pZXXRh4Lnu89w", false) },
      { symbol: "2057.HK", displayName: "ZTO Express", tokens: solana(null) },
      { symbol: "SOL", displayName: "Solana", tokens: solana("So11111111111111111111111111111111111111112") },
      { symbol: "BAD.US", displayName: "Bad", tokens: solana("not a mint") },
    ];
    const fetchImpl = (async () => new Response(JSON.stringify(body), { status: 200 })) as typeof fetch;
    const result = await listBackpackStocks(fetchImpl);
    expect(result.map((c) => [c.symbol, c.mint, c.isVerified, c.dev, c.tags])).toEqual([
      ["AXP", AXP, false, null, ["backpack"]],
      ["BRK.B", "BRKyxuqqxN4ZdGZ5JfQeP4uUCovKy71zqhLDFC3JXFNk", false, null, ["backpack"]],
    ]);
  });

  it("fails on a response that does not match the schema", async () => {
    const fetchImpl = (async () => new Response(JSON.stringify({ error: "nope" }), { status: 200 })) as typeof fetch;
    await expect(listBackpackStocks(fetchImpl)).rejects.toThrow();
  });
});
