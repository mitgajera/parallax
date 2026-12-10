import { describe, expect, it } from "vitest";
import { buildWeekendRows, summarizeWeekend, type WeekendReference, type WeekendTokenInput } from "./model";

function token(overrides: Partial<WeekendTokenInput>): WeekendTokenInput {
  return {
    mint: "mintA",
    rwaId: "nvidia",
    ticker: "NVDA",
    assetName: "NVIDIA",
    tokenSymbol: "NVDAx",
    issuerName: "xStocks",
    referenceSymbol: "NVDA",
    liquidityUsd: 100_000,
    tokenAtClose: 140,
    tokenLatest: 133,
    tokenLatestAt: 1,
    ...overrides,
  };
}

const ref = (r: Partial<WeekendReference>): WeekendReference => ({ recordedClose: 138.81, mondayOpen: 133.375, mondayPreviousClose: 138.81, ...r });

describe("buildWeekendRows", () => {
  it("scales the Friday close by the token's weekend move and scores it against the Monday open", () => {
    const [row] = buildWeekendRows([token({})], new Map([["NVDA", ref({})]]));
    expect(row.status).toBe("scored");
    if (row.status !== "scored") return;
    expect(row.fridayClose).toBe(138.81);
    expect(row.impliedOpen).toBeCloseTo((138.81 * 133) / 140, 10);
    expect(row.impliedMovePct).toBeCloseTo(-5, 10);
    expect(row.actualMovePct).toBeCloseTo((133.375 / 138.81 - 1) * 100, 10);
    expect(row.errorPct).toBeCloseTo(row.impliedMovePct - row.actualMovePct, 10);
    expect(row.directionCorrect).toBe(true);
  });

  it("is unaffected by a per-share unit mismatch between token and stock", () => {
    const [row] = buildWeekendRows([token({ tokenAtClose: 14, tokenLatest: 13.3 })], new Map([["NVDA", ref({})]]));
    expect(row.status === "scored" && row.impliedMovePct).toBeCloseTo(-5, 10);
  });

  it("keeps the most liquid token per asset and counts its issuers", () => {
    const rows = buildWeekendRows(
      [token({ mint: "thin", liquidityUsd: 2_000, tokenLatest: 150 }), token({ mint: "deep", liquidityUsd: 900_000 }), token({ mint: "none", liquidityUsd: null })],
      new Map([["NVDA", ref({})]]),
    );
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ mint: "deep", issuerCount: 3, liquid: true });
  });

  it("is pending until the Monday open quote arrives and falls back to the recorded close", () => {
    const [row] = buildWeekendRows([token({})], new Map([["NVDA", ref({ mondayOpen: null, mondayPreviousClose: null })]]));
    expect(row).toMatchObject({ status: "pending", fridayClose: 138.81 });
  });

  it("excludes rows it cannot score honestly", () => {
    const rows = buildWeekendRows(
      [
        token({ rwaId: "a", ticker: "A", referenceSymbol: "A" }),
        token({ rwaId: "b", ticker: "B", referenceSymbol: "B" }),
        token({ rwaId: "c", ticker: "C", referenceSymbol: "C", tokenLatest: 140 }),
        token({ rwaId: "d", ticker: "D", referenceSymbol: "D", tokenLatest: 300 }),
      ],
      new Map([
        ["B", ref({ mondayPreviousClose: 120 })],
        ["C", ref({})],
        ["D", ref({})],
      ]),
    );
    const reasons = Object.fromEntries(rows.map((row) => [row.ticker, row.status === "excluded" ? row.reason : row.status]));
    expect(reasons).toEqual({ A: "no_close", B: "close_mismatch", C: "no_weekend_trading", D: "implausible_move" });
  });

  it("drops tokens with no usable price", () => {
    expect(buildWeekendRows([token({ tokenAtClose: 0 })], new Map([["NVDA", ref({})]]))).toEqual([]);
  });
});

describe("summarizeWeekend", () => {
  it("scores liquid rows only and compares against assuming no move", () => {
    const refs = new Map([
      ["UP", ref({ recordedClose: 100, mondayPreviousClose: 100, mondayOpen: 104 })],
      ["DN", ref({ recordedClose: 100, mondayPreviousClose: 100, mondayOpen: 98 })],
      ["THIN", ref({ recordedClose: 100, mondayPreviousClose: 100, mondayOpen: 90 })],
    ]);
    const rows = buildWeekendRows(
      [
        token({ rwaId: "up", ticker: "UP", referenceSymbol: "UP", tokenAtClose: 100, tokenLatest: 103 }),
        token({ rwaId: "dn", ticker: "DN", referenceSymbol: "DN", tokenAtClose: 100, tokenLatest: 101 }),
        token({ rwaId: "thin", ticker: "THIN", referenceSymbol: "THIN", liquidityUsd: 100, tokenAtClose: 100, tokenLatest: 110 }),
      ],
      refs,
    );
    const summary = summarizeWeekend(rows);
    expect(summary.scored).toBe(2);
    expect(summary.directionHits).toBe(1);
    expect(summary.directionHitPct).toBe(50);
    expect(summary.meanAbsErrorPct).toBeCloseTo(2, 10);
    expect(summary.medianAbsErrorPct).toBeCloseTo(2, 10);
    expect(summary.baselineMeanAbsErrorPct).toBeCloseTo(3, 10);
    expect(summary.errorReductionPct).toBeCloseTo(100 / 3, 10);
    expect(summary.alwaysUpHits).toBe(1);
    expect(summary.alwaysUpHitPct).toBe(50);
  });

  it("returns nulls when nothing is scored", () => {
    expect(summarizeWeekend([])).toEqual({
      scored: 0,
      directionHits: 0,
      directionHitPct: null,
      medianAbsErrorPct: null,
      meanAbsErrorPct: null,
      baselineMeanAbsErrorPct: null,
      errorReductionPct: null,
      alwaysUpHits: 0,
      alwaysUpHitPct: null,
    });
  });
});

describe("buildWeekendRows with an onchain commit", () => {
  it("scores the committed move instead of a recomputed one", () => {
    const [row] = buildWeekendRows([token({})], new Map([["NVDA", ref({})]]), new Map([["mintA", -3]]));
    expect(row.status).toBe("scored");
    if (row.status !== "scored") return;
    expect(row.impliedMovePct).toBeCloseTo(-3, 10);
    expect(row.impliedOpen).toBeCloseTo(138.81 * 0.97, 10);
    expect(row.actualMovePct).toBeCloseTo((133.375 / 138.81 - 1) * 100, 10);
  });

  it("excludes a liquid asset that was not in the commit", () => {
    const [row] = buildWeekendRows([token({})], new Map([["NVDA", ref({})]]), new Map([["other", 1]]));
    expect(row).toMatchObject({ status: "excluded", reason: "not_committed" });
  });

  it("keeps thin assets on the live calculation", () => {
    const [row] = buildWeekendRows([token({ liquidityUsd: 100 })], new Map([["NVDA", ref({})]]), new Map());
    expect(row.status).toBe("scored");
  });
});
