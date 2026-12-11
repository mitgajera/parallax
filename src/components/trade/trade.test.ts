import { Keypair, PublicKey, SystemProgram, TransactionMessage, VersionedTransaction } from "@solana/web3.js";
import { describe, expect, it } from "vitest";
import type { Asset } from "@/lib/domain/types";
import orders from "@/lib/trade/__fixtures__/jupiter-orders.json";
import type { QuoteResponse } from "@/lib/trade/types";
import { USDC_MINT as SERVER_USDC_MINT } from "@/lib/sources/jupiter/client";
import { USDC_MINT as API_USDC_MINT, quoteMatchesRequest, quoteResponseSchema } from "./api";
import { addPaperTrade, PAPER_MAX_TRADES, PAPER_STORAGE_KEY, paperPnl, parsePaperBook, readPaperBook, removeTradesForMint, serializePaperBook, writePaperBook, type PaperTrade } from "./paper";
import { receiptLines, referenceComparison } from "./receipt";
import { journalEntry } from "./journal-entry";
import { findTradeListing } from "./registry-lookup";
import {
  executeErrorMessage,
  executeOutcome,
  formatCountdown,
  formatTokenAmount,
  isUserRejection,
  localDeadline,
  nextRefreshDelay,
  parseServerDate,
  parseSizeInput,
  parseTicketParams,
  quoteErrorMessage,
} from "./ticket-model";
import { base58Encode, base64ToBytes, bytesToBase64, decodeOrderTransaction, encodeSignedTransaction, transactionSignature } from "./tx";

const TOKEN_MINT = "XsDoVfqeBukxuZHWhdvWHBhgEHjGNst4MLodqsJHzoB";
const USDC_MINT = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";

function quote(overrides: Partial<QuoteResponse> = {}): QuoteResponse {
  return {
    mint: TOKEN_MINT,
    side: "buy",
    sizeUsd: 100,
    input: { mint: USDC_MINT, symbol: "USDC", decimals: 6, amountRaw: "100000000", amountUi: 100, usd: 100 },
    output: { mint: TOKEN_MINT, symbol: "TSLAx", decimals: 8, amountRaw: "28571428", amountUi: 0.28571428, usd: 99.6 },
    minOutput: null,
    effectivePricePerShareUsd: 350,
    referencePrice: 348,
    referenceObservedAt: 1_000_000 - 60_000,
    referenceSessionOpen: true,
    vsReferencePct: 0.57,
    feeBps: 5,
    router: "iris",
    observedAt: 1_000_000,
    expiresAt: 1_030_000,
    order: null,
    ...overrides,
  };
}

describe("parseSizeInput", () => {
  it("accepts plain amounts, dollar signs and thousands separators", () => {
    expect(parseSizeInput("250")).toEqual({ ok: true, value: 250 });
    expect(parseSizeInput(" $1,000.50 ")).toEqual({ ok: true, value: 1000.5 });
    expect(parseSizeInput("10")).toEqual({ ok: true, value: 10 });
    expect(parseSizeInput("50000")).toEqual({ ok: true, value: 50000 });
  });

  it("rejects empty, malformed and out of range sizes with specific messages", () => {
    expect(parseSizeInput("")).toEqual({ ok: false, error: "Enter a size in USD." });
    expect(parseSizeInput("abc").ok).toBe(false);
    expect(parseSizeInput("-5").ok).toBe(false);
    expect(parseSizeInput("1e3").ok).toBe(false);
    expect(parseSizeInput("10.123").ok).toBe(false);
    expect(parseSizeInput("9.99")).toEqual({ ok: false, error: "Minimum size is $10." });
    expect(parseSizeInput("50000.01")).toEqual({ ok: false, error: "Maximum size is $50,000." });
  });
});

describe("parseTicketParams", () => {
  it("reads side and a valid size", () => {
    expect(parseTicketParams({ side: "sell", size: "1000" })).toEqual({ side: "sell", sizeInput: "1000" });
  });

  it("falls back to buy and $100 for missing or invalid params", () => {
    expect(parseTicketParams({})).toEqual({ side: "buy", sizeInput: "100" });
    expect(parseTicketParams({ side: "short", size: "abc" })).toEqual({ side: "buy", sizeInput: "100" });
    expect(parseTicketParams({ side: ["sell", "buy"], size: ["20"] })).toEqual({ side: "sell", sizeInput: "20" });
    for (const size of ["", "-50", "1e3", "250.123", "0x10", "Infinity", "$250"]) {
      expect(parseTicketParams({ size })).toEqual({ side: "buy", sizeInput: "100" });
    }
  });

  it("clamps an out-of-range deep-link size to the ticket limits", () => {
    expect(parseTicketParams({ side: "short", size: "999999" })).toEqual({ side: "buy", sizeInput: "50000" });
    expect(parseTicketParams({ size: "1" })).toEqual({ side: "buy", sizeInput: "10" });
    expect(parseTicketParams({ side: "buy", size: "250" })).toEqual({ side: "buy", sizeInput: "250" });
  });
});

describe("quoteErrorMessage", () => {
  it("maps statuses to plain language", () => {
    expect(quoteErrorMessage(429, null)).toMatch(/Too many quote requests/);
    expect(quoteErrorMessage(422, null)).toMatch(/No route/);
    expect(quoteErrorMessage(502, "boom")).toMatch(/did not respond/);
    expect(quoteErrorMessage(404, null)).toMatch(/not in the verified registry/);
    expect(quoteErrorMessage(400, "sizeUsd too small")).toContain("sizeUsd too small");
    expect(quoteErrorMessage(0, null)).toMatch(/Could not get a quote/);
  });
});

describe("quote expiry", () => {
  it("uses the server clock from the Date header when available", () => {
    expect(localDeadline({ expiresAt: 1_030_000, observedAt: 1_000_000, serverNow: 1_010_000, receivedAt: 5_000 })).toBe(25_000);
  });

  it("falls back to observedAt and never goes negative", () => {
    expect(localDeadline({ expiresAt: 1_030_000, observedAt: 1_000_000, serverNow: null, receivedAt: 5_000 })).toBe(35_000);
    expect(localDeadline({ expiresAt: 1_000_000, observedAt: 1_000_000, serverNow: 2_000_000, receivedAt: 5_000 })).toBe(5_000);
  });

  it("ignores a server clock earlier than the quote", () => {
    expect(localDeadline({ expiresAt: 1_030_000, observedAt: 1_000_000, serverNow: 900_000, receivedAt: 0 })).toBe(30_000);
  });

  it("parses HTTP dates", () => {
    expect(parseServerDate("Wed, 02 Dec 2026 15:00:00 GMT")).toBe(Date.UTC(2026, 11, 2, 15));
    expect(parseServerDate("nonsense")).toBeNull();
    expect(parseServerDate(null)).toBeNull();
  });

  it("formats a countdown and clamps at zero", () => {
    expect(formatCountdown(65_000)).toBe("1:05");
    expect(formatCountdown(400)).toBe("0:01");
    expect(formatCountdown(-1)).toBe("0:00");
  });

  it("never schedules an automatic refresh sooner than 10 seconds", () => {
    expect(nextRefreshDelay(1_000, 0)).toBe(10_000);
    expect(nextRefreshDelay(25_000, 0)).toBe(25_000);
    expect(nextRefreshDelay(0, 5_000)).toBe(10_000);
  });
});

describe("isUserRejection", () => {
  it("detects wallet rejections in common shapes", () => {
    expect(isUserRejection({ code: 4001 })).toBe(true);
    expect(isUserRejection(new Error("User rejected the request."))).toBe(true);
    expect(isUserRejection({ name: "WalletSignTransactionError", message: "", error: { code: 4001 } })).toBe(true);
    expect(isUserRejection({ message: "failed", cause: { message: "Transaction cancelled" } })).toBe(true);
    expect(isUserRejection({ name: "WalletSignTransactionError", message: "", error: { message: "User declined" } })).toBe(true);
    expect(isUserRejection({ name: "UserRejectedRequestError", message: "" })).toBe(true);
  });

  it("does not treat real failures as rejections", () => {
    expect(isUserRejection(new Error("Blockhash not found"))).toBe(false);
    expect(isUserRejection(null)).toBe(false);
    expect(isUserRejection("rejected")).toBe(false);
    expect(isUserRejection(new Error("Transaction rejected: blockhash expired"))).toBe(false);
    expect(isUserRejection({ name: "WalletSignTransactionError", message: "Signature verification rejected by program" })).toBe(false);
    expect(isUserRejection({ name: "WalletSignTransactionError", message: "", error: { message: "Request cancelled due to timeout" } })).toBe(false);
  });
});

describe("formatTokenAmount", () => {
  it("scales precision with size and token decimals", () => {
    expect(formatTokenAmount(1234.5678, 6)).toBe("1,234.57");
    expect(formatTokenAmount(12.345678, 6)).toBe("12.3457");
    expect(formatTokenAmount(0.28571428, 8)).toBe("0.28571428");
    expect(formatTokenAmount(5, 0)).toBe("5");
    expect(formatTokenAmount(Number.NaN, 6)).toBe("n/a");
  });
});

describe("paper book", () => {
  const trade: PaperTrade = { id: "a", mint: TOKEN_MINT, symbol: "TSLAx", side: "buy", sizeUsd: 100, entryPricePerShareUsd: 350, at: 1 };

  it("round trips through serialization", () => {
    expect(parsePaperBook(serializePaperBook([trade]))).toEqual([trade]);
  });

  it("rejects malformed storage and drops invalid trades", () => {
    expect(parsePaperBook(null)).toEqual([]);
    expect(parsePaperBook("{not json")).toEqual([]);
    expect(parsePaperBook(JSON.stringify({ version: 2, trades: [trade] }))).toEqual([]);
    expect(parsePaperBook(JSON.stringify([trade]))).toEqual([]);
    const mixed = JSON.stringify({ version: 1, trades: [trade, { ...trade, sizeUsd: -1 }, { ...trade, side: "long" }, "x"] });
    expect(parsePaperBook(mixed)).toEqual([trade]);
  });

  it("caps the book and keeps newest first", () => {
    let book: PaperTrade[] = [];
    for (let i = 0; i < PAPER_MAX_TRADES + 5; i++) book = addPaperTrade(book, { ...trade, id: String(i) });
    expect(book).toHaveLength(PAPER_MAX_TRADES);
    expect(book[0].id).toBe(String(PAPER_MAX_TRADES + 4));
  });

  it("clears trades for one mint only", () => {
    expect(removeTradesForMint([trade, { ...trade, id: "b", mint: USDC_MINT }], TOKEN_MINT).map((t) => t.id)).toEqual(["b"]);
  });

  it("survives storage that throws", () => {
    const throwing = {
      getItem: () => {
        throw new Error("denied");
      },
      setItem: () => {
        throw new Error("quota");
      },
    };
    expect(readPaperBook(throwing)).toEqual([]);
    expect(writePaperBook(throwing, [trade])).toBe(false);
    expect(readPaperBook(null)).toEqual([]);
    expect(writePaperBook(null, [trade])).toBe(false);
  });

  it("writes under the versioned key", () => {
    const store = new Map<string, string>();
    const storage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v) };
    expect(writePaperBook(storage, [trade])).toBe(true);
    expect(store.has(PAPER_STORAGE_KEY)).toBe(true);
    expect(readPaperBook(storage)).toEqual([trade]);
  });
});

describe("paperPnl", () => {
  it("gains on a buy when the price rises", () => {
    const pnl = paperPnl({ side: "buy", sizeUsd: 1000, entryPricePerShareUsd: 100 }, 102);
    expect(pnl?.pnlPct).toBeCloseTo(2, 9);
    expect(pnl?.pnlUsd).toBeCloseTo(20, 9);
  });

  it("gains on a sell when the price falls", () => {
    const pnl = paperPnl({ side: "sell", sizeUsd: 1000, entryPricePerShareUsd: 100 }, 99);
    expect(pnl?.pnlPct).toBeCloseTo(1, 9);
    expect(pnl?.pnlUsd).toBeCloseTo(10, 9);
  });

  it("returns null without a valid mark", () => {
    expect(paperPnl({ side: "buy", sizeUsd: 1000, entryPricePerShareUsd: 100 }, null)).toBeNull();
    expect(paperPnl({ side: "buy", sizeUsd: 1000, entryPricePerShareUsd: 100 }, 0)).toBeNull();
    expect(paperPnl({ side: "buy", sizeUsd: 1000, entryPricePerShareUsd: 100 }, Number.NaN)).toBeNull();
  });
});

describe("quote response checks", () => {
  it("validates the contract shape", () => {
    expect(quoteResponseSchema.safeParse(quote()).success).toBe(true);
    expect(quoteResponseSchema.safeParse({ ...quote(), feeBps: "5" }).success).toBe(false);
    expect(quoteResponseSchema.safeParse({ ...quote(), input: { ...quote().input, amountRaw: "-1" } }).success).toBe(false);
  });

  it("matches the request it answers, including the token leg", () => {
    const request = { mint: TOKEN_MINT, side: "buy" as const, sizeUsd: 100 };
    expect(quoteMatchesRequest(quote(), request)).toBe(true);
    expect(quoteMatchesRequest(quote({ sizeUsd: 200 }), request)).toBe(false);
    expect(quoteMatchesRequest(quote({ side: "sell" }), request)).toBe(false);
    const swapped = quote({ output: { ...quote().output, mint: USDC_MINT } });
    expect(quoteMatchesRequest(swapped, request)).toBe(false);
  });

  it("requires the other leg to be USDC and the minimum output to match the output mint", () => {
    const request = { mint: TOKEN_MINT, side: "buy" as const, sizeUsd: 100 };
    const otherInput = quote({ input: { ...quote().input, mint: "So11111111111111111111111111111111111111112" } });
    expect(quoteMatchesRequest(otherInput, request)).toBe(false);
    const output = quote().output;
    expect(quoteMatchesRequest(quote({ minOutput: { ...output, mint: USDC_MINT } }), request)).toBe(false);
    expect(quoteMatchesRequest(quote({ minOutput: output }), request)).toBe(true);
    expect(API_USDC_MINT).toBe(SERVER_USDC_MINT);
  });

  it("requires an order when a taker was given", () => {
    const request = { mint: TOKEN_MINT, side: "buy" as const, sizeUsd: 100, taker: "x" };
    expect(quoteMatchesRequest(quote(), request)).toBe(false);
    expect(quoteMatchesRequest(quote({ order: { requestId: "r", transaction: "t" } }), request)).toBe(true);
  });
});

describe("receiptLines", () => {
  it("lists exactly what will be signed", () => {
    const wallet = "9xQeWvG816bUx9EPjHmaT23yvVM2ZWbrrpZb9PusVFin";
    const lines = receiptLines(quote({ order: { requestId: "0123456789abcdef", transaction: "t" } }), wallet);
    const byLabel = Object.fromEntries(lines.map((line) => [line.label, line]));
    expect(byLabel["From wallet"].value).toBe("9xQe…VFin");
    expect(byLabel["You pay"].value).toBe("100 USDC");
    expect(byLabel["You pay"].detail).toContain("EPjF…Dt1v");
    expect(byLabel["You receive (quoted)"].value).toBe("0.28571428 TSLAx");
    expect(byLabel["You receive (quoted)"].detail).toContain("XsDo…HzoB");
    expect(byLabel.Router.value).toBe("iris");
    expect(byLabel.Fee.value).toBe("5 bps");
    expect(byLabel.Request.value).toBe("0123…cdef");
  });
});

describe("registry lookup", () => {
  const registry: Asset[] = [
    {
      rwaId: "tesla",
      name: "Tesla",
      ticker: "TSLA",
      assetClass: "stock",
      referenceSymbol: "TSLA",
      tokens: [{ coinId: "tesla-xstock", symbol: "TSLAx", issuerId: null, issuerName: "xStocks", mint: TOKEN_MINT }],
    },
  ];

  it("finds verified mints only", () => {
    expect(findTradeListing(registry, TOKEN_MINT)?.ticker).toBe("TSLA");
    expect(findTradeListing(registry, USDC_MINT)).toBeNull();
    expect(findTradeListing(registry, "")).toBeNull();
    expect(findTradeListing(registry, "x".repeat(65))).toBeNull();
  });
});

describe("transaction encoding", () => {
  it("round trips base64", () => {
    const bytes = new Uint8Array([0, 1, 2, 250, 255]);
    expect(Array.from(base64ToBytes(bytesToBase64(bytes)))).toEqual([0, 1, 2, 250, 255]);
  });

  it("decodes a real gasless JupiterZ order for the taker and re-encodes it", () => {
    const order = orders.find((entry) => entry.label === "buy-NVDAX-40000")!;
    const decoded = decodeOrderTransaction(order.transaction, order.taker, { inputMint: order.inputMint, outputMint: order.outputMint });
    expect(decoded.ok).toBe(true);
    if (decoded.ok) {
      expect(decoded.transaction.message.staticAccountKeys[0].toBase58()).not.toBe(order.taker);
      expect(encodeSignedTransaction(decoded.transaction)).toBe(order.transaction);
    }
  });

  it("refuses a real order for another wallet", () => {
    const order = orders.find((entry) => entry.label === "buy-NVDAX-50")!;
    const decoded = decodeOrderTransaction(order.transaction, Keypair.generate().publicKey.toBase58(), { inputMint: order.inputMint, outputMint: order.outputMint });
    expect(decoded).toEqual({ ok: false, error: "The transaction did not pass safety checks for your connected wallet. Not signing it." });
  });

  it("refuses a transaction that drains SOL from the connected wallet", () => {
    const user = Keypair.generate().publicKey;
    const message = new TransactionMessage({
      payerKey: user,
      recentBlockhash: "11111111111111111111111111111111",
      instructions: [SystemProgram.transfer({ fromPubkey: user, toPubkey: Keypair.generate().publicKey, lamports: 10_000_000_000 })],
    }).compileToV0Message();
    expect(decodeOrderTransaction(bytesToBase64(new VersionedTransaction(message).serialize()), user.toBase58(), { inputMint: USDC_MINT, outputMint: TOKEN_MINT }).ok).toBe(false);
  });

  it("computes the base58 signature of a signed transaction and none for an unsigned one", () => {
    const payer = Keypair.generate();
    const message = new TransactionMessage({ payerKey: payer.publicKey, recentBlockhash: "11111111111111111111111111111111", instructions: [] }).compileToV0Message();
    const tx = new VersionedTransaction(message);
    expect(transactionSignature(tx)).toBeNull();
    tx.sign([payer]);
    const signature = transactionSignature(tx)!;
    expect(signature).toMatch(/^[1-9A-HJ-NP-Za-km-z]{86,88}$/);
    expect(base58Encode(tx.signatures[0])).toBe(signature);
  });

  it("encodes base58 like the reference alphabet, keeping leading zeros", () => {
    expect(base58Encode(new Uint8Array([0, 0, 1]))).toBe("112");
    expect(base58Encode(new PublicKey("JUP6LkbZbjS1jKKwapdHNy74zcZ3tLUZoi5QNyVTaV4").toBytes())).toBe("JUP6LkbZbjS1jKKwapdHNy74zcZ3tLUZoi5QNyVTaV4");
    expect(base58Encode(new Uint8Array(32))).toBe("11111111111111111111111111111111");
  });

  it("refuses unreadable bytes", () => {
    expect(decodeOrderTransaction("AAAA", "x", { inputMint: USDC_MINT, outputMint: TOKEN_MINT }).ok).toBe(false);
  });
});

describe("referenceComparison", () => {
  it("colours a fresh reference as premium or discount", () => {
    expect(referenceComparison(quote({ vsReferencePct: 0.57 }))).toEqual({ text: "+0.57% above real", tone: "premium" });
    expect(referenceComparison(quote({ vsReferencePct: -1.2 }))).toEqual({ text: "−1.20% below real", tone: "discount" });
  });

  it("labels a reference older than 10 minutes as last-close drift, never premium or discount", () => {
    const closed = referenceComparison(quote({ vsReferencePct: -3.9, referenceObservedAt: Date.parse("2026-12-03T21:00:00Z"), observedAt: Date.parse("2026-12-04T09:00:00Z") }));
    expect(closed.tone).toBe("drift");
    expect(closed.text).toBe("−3.90% vs last close at 16:00:00 ET, drift, not tradable");
  });

  it("uses drift wording for a fresh reference when the session is closed or unknown", () => {
    for (const referenceSessionOpen of [false, null]) {
      const result = referenceComparison(quote({ vsReferencePct: 0.57, referenceSessionOpen }));
      expect(result.tone).toBe("drift");
      expect(result.text).toMatch(/drift, not tradable$/);
    }
  });

  it("reports a missing reference", () => {
    expect(referenceComparison(quote({ vsReferencePct: null, referencePrice: null, referenceObservedAt: null })).tone).toBe("none");
  });
});

describe("receiptLines minimum output", () => {
  it("adds a receive-at-least line only when a minimum is quoted", () => {
    const wallet = "9xQeWvG816bUx9EPjHmaT23yvVM2ZWbrrpZb9PusVFin";
    expect(receiptLines(quote(), wallet).some((line) => line.label === "You receive at least")).toBe(false);
    const withMin = receiptLines(quote({ minOutput: { mint: TOKEN_MINT, symbol: "TSLAx", decimals: 8, amountRaw: "28428571", amountUi: 0.28428571, usd: 99.1 } }), wallet);
    expect(withMin.find((line) => line.label === "You receive at least")?.value).toBe("0.28428571 TSLAx");
  });
});

describe("executeOutcome", () => {
  const local = "5".repeat(88);

  it("reports an unknown status with the locally computed signature on 502 or a network error", () => {
    for (const status of [0, 502, 504]) {
      expect(executeOutcome({ ok: false, status, message: "x" }, local)).toMatchObject({ status: "unknown", signature: local });
    }
  });

  it("treats client errors as not sent", () => {
    expect(executeOutcome({ ok: false, status: 429, message: "slow down" }, local)).toEqual({ status: "failed", message: "slow down", signature: null });
  });

  it("shows success even when the server returns an empty signature", () => {
    expect(executeOutcome({ ok: true, data: { status: "Success", signature: null, error: null } }, local)).toEqual({ status: "success", signature: local });
    expect(executeOutcome({ ok: true, data: { status: "Success", signature: "", error: null } }, null)).toEqual({ status: "success", signature: null });
    expect(executeOutcome({ ok: true, data: { status: "Success", signature: "abc", error: null } }, local)).toEqual({ status: "success", signature: "abc" });
  });

  it("passes through onchain failures", () => {
    expect(executeOutcome({ ok: true, data: { status: "Failed", signature: "abc", error: "expired" } }, local)).toEqual({ status: "failed", message: "expired", signature: "abc" });
  });
});

describe("journalEntry", () => {
  const SIGNATURE = "5".repeat(88);
  const WALLET = "3J4BpYfVAtUstPYd1fedEw2sfcXWQLqVgnUGE4fa1A9L";

  it("records a buy in underlying shares with price from the amounts and the mid gap", () => {
    const entry = journalEntry(quote({ midGapPct: 0.4 }), WALLET, SIGNATURE, 1_000_500);
    expect(entry).toEqual({
      signature: SIGNATURE,
      wallet: WALLET,
      mint: TOKEN_MINT,
      side: "buy",
      tokenAmount: 0.28571428,
      usdcAmount: 100,
      pricePerShareUsd: 100 / 0.28571428,
      referencePrice: 348,
      gapPct: 0.4,
      entryDrift: false,
      filled: false,
      at: 1_000_500,
    });
  });

  it("records a sell from the token input and USDC output and keeps unknown values null", () => {
    const sell = quote({
      side: "sell",
      input: { mint: TOKEN_MINT, symbol: "TSLAx", decimals: 8, amountRaw: "28571428", amountUi: 0.28571428, usd: 100 },
      output: { mint: USDC_MINT, symbol: "USDC", decimals: 6, amountRaw: "99500000", amountUi: 99.5, usd: 99.5 },
      referencePrice: null,
      vsReferencePct: null,
    });
    const entry = journalEntry(sell, WALLET, SIGNATURE, 1);
    expect(entry).toMatchObject({ side: "sell", tokenAmount: 0.28571428, usdcAmount: 99.5, pricePerShareUsd: 99.5 / 0.28571428, referencePrice: null, gapPct: null });
  });

  it("uses the actual fill amounts from execute when Jupiter returns them", () => {
    const entry = journalEntry(quote(), WALLET, SIGNATURE, 1, { inputAmountRaw: "100000000", outputAmountRaw: "28400000" });
    expect(entry.filled).toBe(true);
    expect(entry.usdcAmount).toBe(100);
    expect(entry.tokenAmount).toBeCloseTo(0.284, 10);
    expect(entry.pricePerShareUsd).toBeCloseTo(100 / 0.284, 6);
  });

  it("falls back to the quote when fill amounts are missing or malformed", () => {
    expect(journalEntry(quote(), WALLET, SIGNATURE, 1, { inputAmountRaw: null, outputAmountRaw: "0" })).toMatchObject({ filled: false, tokenAmount: 0.28571428 });
  });

  it("never records a drift gap as a paid premium", () => {
    const entry = journalEntry(quote({ referenceSessionOpen: false, midGapPct: 2 }), WALLET, SIGNATURE, 1);
    expect(entry).toMatchObject({ entryDrift: true, gapPct: null, referencePrice: 348 });
    expect(journalEntry(quote({ referenceSessionOpen: null, midGapPct: 2 }), WALLET, SIGNATURE, 1).gapPct).toBeNull();
  });
});

describe("quoteErrorMessage for wallet problems", () => {
  it("passes through our own 422 reason and explains a region block", () => {
    expect(quoteErrorMessage(422, "Not enough USDC in this wallet for this size")).toBe("Not enough USDC in this wallet for this size");
    expect(quoteErrorMessage(451, null)).toMatch(/not available in your region/);
    expect(executeErrorMessage(451, "x")).toMatch(/not available in your region/);
  });
});
