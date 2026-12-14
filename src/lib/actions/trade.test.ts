import { Keypair, PublicKey, TransactionMessage, VersionedTransaction, SystemProgram } from "@solana/web3.js";
import { describe, expect, it } from "vitest";
import { blinkUrls } from "./links";
import { ACTION_HEADERS, ACTIONS_JSON, actionBaseUrl, SOLANA_MAINNET } from "./spec";
import { buildTradeAction, findListing, parseAccount, parseTradeQuery, signedPct, transactionMessage, walletOnlySigner, type TradeActionInput } from "./trade";
import type { QuoteResponse } from "@/lib/trade/types";

const MINT = "Xsc9qvGR1efVDFGLrVsmkzv3qi45LTBjeUKSPmx9qEh";
const NOW = Date.UTC(2026, 11, 10, 16, 0);
const WALLET = Keypair.generate().publicKey.toBase58();

const registry = [
  {
    rwaId: "nvidia",
    name: "Nvidia",
    ticker: "NVDA",
    assetClass: "stock" as const,
    referenceSymbol: "NVDA",
    tokens: [{ coinId: "nvidia-xstock", symbol: "NVDAx", issuerId: "xstocks-ecosystem", issuerName: "xStocks", mint: MINT }],
  },
];

function input(overrides: Partial<TradeActionInput> = {}): TradeActionInput {
  return {
    ...findListing(registry, MINT)!,
    baseUrl: "https://parallax.example",
    latest: { observedAt: NOW, gapPct: -0.42, verdict: "premium", driftReason: null },
    listedAs: null,
    restrictedMessage: null,
    ...overrides,
  };
}

describe("parseTradeQuery", () => {
  const parse = (query: string) => parseTradeQuery(new URLSearchParams(query));

  it("accepts a buy within the ticket limits", () => {
    expect(parse("amount=25")).toEqual({ ok: true, value: { side: "buy", amountUsd: 25 } });
    expect(parse("side=sell&amount=10.5")).toEqual({ ok: true, value: { side: "sell", amountUsd: 10.5 } });
    expect(parse("amount=50000")).toMatchObject({ ok: true });
  });

  it("rejects amounts outside the limits or malformed", () => {
    for (const amount of ["9.99", "50000.01", "0", "-25", "1e3", "25.001", "abc", "", "Infinity", "NaN", " "]) {
      expect(parse(`amount=${encodeURIComponent(amount)}`).ok, amount).toBe(false);
    }
    expect(parse("side=buy").ok).toBe(false);
  });

  it("rejects unknown sides", () => {
    expect(parse("side=short&amount=25")).toEqual({ ok: false, message: "side must be buy or sell" });
  });
});

describe("parseAccount", () => {
  it("accepts an on-curve base58 wallet", () => {
    expect(parseAccount({ account: WALLET })).toEqual({ ok: true, value: WALLET });
    expect(parseAccount({ account: WALLET, type: "transaction" })).toEqual({ ok: true, value: WALLET });
  });

  it("rejects missing, malformed and off-curve accounts", () => {
    const offCurve = PublicKey.findProgramAddressSync([Buffer.from("x")], SystemProgram.programId)[0].toBase58();
    for (const body of [null, "x", {}, { account: 42 }, { account: "not-a-key" }, { account: `${WALLET}0` }, { account: offCurve }]) {
      expect(parseAccount(body).ok).toBe(false);
    }
  });
});

describe("findListing", () => {
  it("only resolves verified mints", () => {
    expect(findListing(registry, MINT)?.asset.rwaId).toBe("nvidia");
    expect(findListing(registry, "nvidia")).toBeNull();
    expect(findListing(registry, WALLET)).toBeNull();
  });
});

describe("signedPct", () => {
  it("uses a real minus sign and rounds", () => {
    expect(signedPct(-0.4249)).toBe("−0.42%");
    expect(signedPct(1.2)).toBe("+1.20%");
    expect(signedPct(-0.001)).toBe("0.00%");
  });
});

describe("buildTradeAction", () => {
  it("shows a live tradable gap while the market is open", () => {
    const action = buildTradeAction(input());
    expect(action.type).toBe("action");
    expect(action.title).toBe("Buy NVDAx · token −0.42% vs real");
    expect(action.description).toContain("0.42% below real NVDA");
    expect(action.description).toContain("Market open, gap is tradable");
    expect(action.description).toContain("Data by Coingecko");
    expect(action.icon).toBe(`https://parallax.example/api/actions/trade/${MINT}/icon`);
    expect(action.disabled).toBeUndefined();
    expect(action.links.actions.map((link) => link.label)).toEqual(["Buy $25", "Buy $100", "Buy", "Sell"]);
    expect(action.links.actions[0].href).toBe(`https://parallax.example/api/actions/trade/${MINT}?side=buy&amount=25`);
    expect(action.links.actions[2].href).toBe(`https://parallax.example/api/actions/trade/${MINT}?side=buy&amount={amount}`);
    expect(action.links.actions[2].parameters).toEqual([{ type: "number", name: "amount", label: "USDC amount", required: true, min: 10, max: 50_000 }]);
  });

  it("labels drift as not tradable and keeps the buttons", () => {
    const action = buildTradeAction(input({ latest: { observedAt: NOW, gapPct: -0.42, verdict: "drift", driftReason: "market_closed" } }));
    expect(action.title).toBe("Buy NVDAx · drift −0.42% vs real");
    expect(action.description).toContain("Market closed");
    expect(action.description).toContain("not tradable");
    expect(action.description).not.toContain("gap is tradable");
    expect(action.label).toBe("Buy NVDAx (drift)");
    expect(action.links.actions.map((link) => link.label)).toEqual(["Buy $25 (drift)", "Buy $100 (drift)", "Buy (drift)", "Sell (drift)"]);
    expect(action.disabled).toBeUndefined();
  });

  it("labels stale data as stale, never tradable", () => {
    const action = buildTradeAction(input({ latest: { observedAt: NOW, gapPct: 2, verdict: "drift", driftReason: "stale_reference" } }));
    expect(action.title).toBe("Buy NVDAx · stale +2.00% vs real");
    expect(action.label).toBe("Buy NVDAx (stale)");
  });

  it("shows no number when the gap is missing, implausible or the token is relisted", () => {
    const cases: Partial<TradeActionInput>[] = [
      { latest: null },
      { latest: { observedAt: NOW, gapPct: null, verdict: null, driftReason: null } },
      { latest: { observedAt: NOW, gapPct: 80, verdict: "drift", driftReason: "implausible_gap" } },
      { listedAs: "NVDA2" },
    ];
    for (const overrides of cases) {
      const action = buildTradeAction(input(overrides));
      expect(action.title).toBe("Buy NVDAx · Nvidia on Solana");
      expect(action.title + action.description).not.toMatch(/\d+\.\d{2}%/);
      expect(action.description).toContain("Not tradable");
    }
  });

  it("disables the action with a message when the region is restricted", () => {
    const action = buildTradeAction(input({ restrictedMessage: "Not available in your region (US)." }));
    expect(action.disabled).toBe(true);
    expect(action.error).toEqual({ message: "Not available in your region (US)." });
  });
});

describe("walletOnlySigner", () => {
  function transaction(payer: PublicKey, extraSigner?: PublicKey): string {
    const keys = extraSigner ? [{ pubkey: extraSigner, isSigner: true, isWritable: false }] : [];
    const instruction = SystemProgram.transfer({ fromPubkey: payer, toPubkey: Keypair.generate().publicKey, lamports: 1 });
    instruction.keys.push(...keys);
    const message = new TransactionMessage({ payerKey: payer, recentBlockhash: PublicKey.default.toBase58(), instructions: [instruction] }).compileToV0Message();
    return Buffer.from(new VersionedTransaction(message).serialize()).toString("base64");
  }

  it("accepts a transaction the wallet alone pays for and signs", () => {
    expect(walletOnlySigner(transaction(new PublicKey(WALLET)), WALLET)).toBe(true);
  });

  it("rejects co-signed, foreign-payer and malformed transactions", () => {
    expect(walletOnlySigner(transaction(new PublicKey(WALLET), Keypair.generate().publicKey), WALLET)).toBe(false);
    expect(walletOnlySigner(transaction(Keypair.generate().publicKey), WALLET)).toBe(false);
    expect(walletOnlySigner("not base64 tx", WALLET)).toBe(false);
  });
});

describe("transactionMessage", () => {
  const quote: QuoteResponse = {
    mint: MINT,
    side: "buy",
    sizeUsd: 25,
    input: { mint: "usdc", symbol: "USDC", decimals: 6, amountRaw: "25000000", amountUi: 25, usd: 25 },
    output: { mint: MINT, symbol: "NVDAx", decimals: 8, amountRaw: "13520000", amountUi: 0.1352, usd: 24.9 },
    minOutput: { mint: MINT, symbol: "NVDAx", decimals: 8, amountRaw: "13450000", amountUi: 0.1345, usd: 24.8 },
    effectivePricePerShareUsd: 184.9,
    referencePrice: 185.7,
    referenceObservedAt: NOW,
    referenceSessionOpen: true,
    vsReferencePct: -0.43,
    feeBps: 10,
    router: "iris",
    observedAt: NOW,
    expiresAt: NOW + 30_000,
    order: { requestId: "r", transaction: "t" },
  };

  it("describes exactly what is swapped", () => {
    expect(transactionMessage(quote)).toBe("Swap 25 USDC for about 0.1352 NVDAx (at least 0.1345 NVDAx) via Jupiter. Fill −0.43% vs real. Quote valid about 30 seconds.");
  });

  it("flags drift when the market is not open", () => {
    expect(transactionMessage({ ...quote, referenceSessionOpen: false, vsReferencePct: null, minOutput: null })).toBe(
      "Swap 25 USDC for about 0.1352 NVDAx via Jupiter. Market not open: this is drift, not a tradable gap. Quote valid about 30 seconds.",
    );
  });
});

describe("spec plumbing", () => {
  it("sends the required action headers", () => {
    expect(ACTION_HEADERS["Access-Control-Allow-Origin"]).toBe("*");
    expect(ACTION_HEADERS["X-Blockchain-Ids"]).toBe(SOLANA_MAINNET);
    expect(ACTION_HEADERS["X-Action-Version"]).toMatch(/^\d+\.\d+$/);
    expect(ACTION_HEADERS["Access-Control-Expose-Headers"]).toContain("X-Action-Version");
  });

  it("maps trade and asset pages to the action API", () => {
    expect(ACTIONS_JSON.rules).toContainEqual({ pathPattern: "/trade/*", apiPath: "/api/actions/trade/*" });
    expect(ACTIONS_JSON.rules).toContainEqual({ pathPattern: "/asset/*", apiPath: "/api/actions/trade/*" });
  });

  it("prefers the configured site URL and falls back to the request origin", () => {
    expect(actionBaseUrl("http://localhost:3000/api/x", {})).toBe("http://localhost:3000");
    expect(actionBaseUrl("http://evil.example/api/x", { SITE_URL: "https://parallax.example/path" })).toBe("https://parallax.example");
    expect(actionBaseUrl("http://localhost:3000/api/x", { SITE_URL: "http://plain.example" })).toBe("http://localhost:3000");
  });

  it("builds dial.to and direct action links", () => {
    expect(blinkUrls("https://parallax.example", MINT)).toEqual({
      action: `https://parallax.example/api/actions/trade/${MINT}`,
      blink: `https://dial.to/?action=solana-action%3Ahttps%3A%2F%2Fparallax.example%2Fapi%2Factions%2Ftrade%2F${MINT}`,
    });
  });
});
