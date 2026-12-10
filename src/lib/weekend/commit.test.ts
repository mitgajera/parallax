import { describe, expect, it } from "vitest";
import type { MarketClosure } from "@/lib/session/us-equity";
import { buildCommitPayload, commitMemo, committedMoves, inCommitWindow, lockAtFor, prepareCommit, sha256Hex } from "./commit";
import type { WeekendRow } from "./model";

const closure: MarketClosure = {
  closeAt: Date.parse("2026-12-11T21:00:00Z"),
  openAt: Date.parse("2026-12-14T14:30:00Z"),
  closeDate: "2026-12-11",
  openDate: "2026-12-14",
};

const base = { rwaId: "r", assetName: "A", issuerName: "xStocks", issuerCount: 1, liquidityUsd: 100_000, liquid: true, tokenLatestAt: 0 };

const rows: WeekendRow[] = [
  { ...base, ticker: "TSLA", tokenSymbol: "TSLAx", mint: "t", status: "pending", fridayClose: 349.123456, impliedOpen: 351.987654, impliedMovePct: 0.820312345 },
  { ...base, ticker: "AAPL", tokenSymbol: "AAPLx", mint: "a", status: "pending", fridayClose: 200, impliedOpen: 198, impliedMovePct: -1 },
  { ...base, ticker: "THIN", tokenSymbol: "THINx", mint: "x", liquid: false, status: "pending", fridayClose: 10, impliedOpen: 11, impliedMovePct: 10 },
  { ...base, ticker: "GONE", tokenSymbol: "GONEx", mint: "g", status: "excluded", reason: "no_close" },
];

describe("commit window", () => {
  it("locks 15 minutes before the open and stops sending two minutes before it", () => {
    expect(lockAtFor(closure)).toBe(Date.parse("2026-12-14T14:15:00Z"));
    expect(inCommitWindow(closure, Date.parse("2026-12-14T14:14:59Z"))).toBe(false);
    expect(inCommitWindow(closure, Date.parse("2026-12-14T14:15:00Z"))).toBe(true);
    expect(inCommitWindow(closure, Date.parse("2026-12-14T14:27:59Z"))).toBe(true);
    expect(inCommitWindow(closure, Date.parse("2026-12-14T14:28:00Z"))).toBe(false);
    expect(inCommitWindow(closure, closure.openAt)).toBe(false);
  });
});

describe("buildCommitPayload", () => {
  it("keeps liquid pending forecasts, sorted by ticker and rounded", () => {
    const payload = buildCommitPayload(closure, rows);
    expect(payload).toMatchObject({ kind: "parallax.weekend-forecast", v: 1, lockAt: "2026-12-14T14:15:00.000Z", closeAt: "2026-12-11T21:00:00.000Z" });
    expect(payload.forecasts).toEqual([
      { ticker: "AAPL", symbol: "AAPLx", mint: "a", fridayClose: 200, impliedOpen: 198, impliedMovePct: -1 },
      { ticker: "TSLA", symbol: "TSLAx", mint: "t", fridayClose: 349.1235, impliedOpen: 351.9877, impliedMovePct: 0.8203 },
    ]);
  });
});

describe("prepareCommit", () => {
  it("hashes the exact payload text and puts the hash and link in a short memo", () => {
    const prepared = prepareCommit(closure, rows, "https://parallax-v1.vercel.app");
    expect(prepared.count).toBe(2);
    expect(prepared.sha256).toBe(sha256Hex(prepared.payload));
    expect(prepared.sha256).toMatch(/^[0-9a-f]{64}$/);
    expect(prepared.memo).toBe(commitMemo("2026-12-11", prepared.sha256, "https://parallax-v1.vercel.app"));
    expect(prepared.memo).toContain(`sha256:${prepared.sha256}`);
    expect(prepared.memo).toContain("https://parallax-v1.vercel.app/api/weekend/commits/2026-12-11");
    expect(Buffer.byteLength(prepared.memo)).toBeLessThan(300);
  });

  it("is deterministic for the same rows in any order", () => {
    const a = prepareCommit(closure, rows, "https://x.test");
    const b = prepareCommit(closure, [...rows].reverse(), "https://x.test");
    expect(a.payload).toBe(b.payload);
    expect(a.sha256).toBe(b.sha256);
  });

  it("matches a known SHA-256 vector", () => {
    expect(sha256Hex("abc")).toBe("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
  });
});

describe("committedMoves", () => {
  it("reads the committed move per mint", () => {
    const { payload } = prepareCommit(closure, rows, "https://x.test");
    expect([...committedMoves(payload)]).toEqual([
      ["a", -1],
      ["t", 0.8203],
    ]);
  });

  it("ignores a payload of another kind", () => {
    expect(committedMoves(JSON.stringify({ kind: "other", forecasts: [{ mint: "a", impliedMovePct: 1 }] })).size).toBe(0);
  });
});
