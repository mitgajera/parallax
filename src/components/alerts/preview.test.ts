import { describe, expect, it } from "vitest";
import type { AlertCompany, AlertToken } from "./parts";
import { listTickers, meetsRule, previewRows, quietLabel } from "./preview";

const token = (symbol: string, gapPct: number | null, tradable: boolean): AlertToken => ({ mint: symbol, symbol, issuer: "x", gapPct, tradable });
const company = (ticker: string, tokens: AlertToken[]): AlertCompany => ({ rwaId: ticker, ticker, name: ticker, image: null, liq: 0, issuers: [], tokens });

describe("meetsRule", () => {
  it("respects direction and threshold", () => {
    expect(meetsRule(-1.2, 100, "discount")).toBe(true);
    expect(meetsRule(1.2, 100, "discount")).toBe(false);
    expect(meetsRule(1, 100, "premium")).toBe(true);
    expect(meetsRule(0.99, 100, "premium")).toBe(false);
    expect(meetsRule(-1.5, 100, "both")).toBe(true);
    expect(meetsRule(0.5, 100, "both")).toBe(false);
  });
});

describe("previewRows", () => {
  it("fires only on tradable gaps past the trigger and ranks them first", () => {
    const rows = previewRows(
      [
        company("AAA", [token("aA", 0.3, true)]),
        company("BBB", [token("bA", -2, false)]),
        company("CCC", [token("cA", 0.2, true), token("cB", -1.5, true)]),
        company("DDD", [token("dA", null, false)]),
      ],
      100,
      "both",
    );
    expect(rows.map((row) => [row.company.ticker, row.state, row.token?.symbol ?? null])).toEqual([
      ["CCC", "fires", "cB"],
      ["AAA", "under", "aA"],
      ["BBB", "drift", "bA"],
      ["DDD", "none", null],
    ]);
  });

  it("never fires while gaps are drift", () => {
    const rows = previewRows([company("AAA", [token("aA", -5, false)])], 10, "discount");
    expect(rows[0].state).toBe("drift");
  });

  it("does not fire on an invalid threshold", () => {
    const rows = previewRows([company("AAA", [token("aA", -5, true)])], Number.NaN, "both");
    expect(rows[0].state).toBe("under");
  });
});

describe("labels", () => {
  it("lists tickers", () => {
    expect(listTickers(["NVDA"])).toBe("NVDA");
    expect(listTickers(["NVDA", "TSLA", "AAPL"])).toBe("NVDA, TSLA or AAPL");
    expect(listTickers(["A", "B", "C", "D"])).toBe("any of 4 companies");
  });

  it("formats quiet hours", () => {
    expect(quietLabel({ start: 22, end: 7 }, "America/New_York")).toBe("22:00 to 07:00 America/New York");
  });
});
