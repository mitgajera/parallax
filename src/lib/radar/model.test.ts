import { describe, expect, it } from "vitest";
import type { KaminoMarketData } from "@/lib/sources/kamino/client";
import type { KaminoReserve } from "@/lib/sources/kamino/layout";
import {
  accruedFactor,
  buildLoans,
  collateralExposure,
  isLiquidatable,
  liquidationCurve,
  liquidationMove,
  nearestLoans,
  type RadarLoan,
  scenarioImpact,
  type StockCollateralInfo,
} from "./model";

const NVDA: StockCollateralInfo = { rwaId: "nvidia", ticker: "NVDA", symbol: "NVDAx", issuerName: "xStocks" };
const TSLA: StockCollateralInfo = { rwaId: "tesla", ticker: "TSLA", symbol: "TSLAx", issuerName: "xStocks" };
const RATE = 2n ** 60n;

interface Leg {
  mint: string;
  value: number;
  lt?: number;
  bf?: number;
  stock?: StockCollateralInfo;
}

function loan(address: string, debts: Leg[], collateral: Leg[]): RadarLoan {
  const debtPositions = debts.map((d) => ({ mint: d.mint, name: d.stock?.symbol ?? d.mint, valueUsd: d.value, borrowFactor: d.bf ?? 1, stock: d.stock ?? null }));
  return {
    address,
    market: "xStocks Market",
    debts: debtPositions,
    debtUsd: debtPositions.reduce((sum, d) => sum + d.valueUsd, 0),
    collateral: collateral.map((c) => ({ mint: c.mint, name: c.stock?.symbol ?? c.mint, valueUsd: c.value, liquidationThresholdPct: c.lt ?? 65, stock: c.stock ?? null })),
  };
}

const usd = (value: number, bf = 1): Leg => ({ mint: "usdc", value, bf });

function reserve(overrides: Partial<KaminoReserve>): KaminoReserve {
  return {
    address: "R",
    mint: "M",
    name: "X",
    decimals: 6,
    priceUsd: 1,
    priceUpdatedAt: 0,
    liquidityPerCollateral: 1,
    loanToValuePct: 50,
    liquidationThresholdPct: 60,
    borrowFactorPct: 100,
    status: 0,
    cumulativeBorrowRate: RATE,
    ...overrides,
  };
}

describe("accruedFactor", () => {
  it("scales debt by reserve rate over the loan's snapshot rate", () => {
    expect(accruedFactor((RATE * 105n) / 100n, RATE)).toBeCloseTo(1.05, 10);
  });

  it("falls back to 1 for a missing or newer snapshot rate", () => {
    expect(accruedFactor(RATE, 0n)).toBe(1);
    expect(accruedFactor(RATE, RATE * 2n)).toBe(1);
  });
});

describe("liquidationMove", () => {
  it("solves the uniform stock move that makes debt equal liquidation capacity", () => {
    const l = loan("a", [usd(500)], [{ mint: "nvda", value: 1000, stock: NVDA }]);
    const move = liquidationMove(l)!;
    expect(move).toBeCloseTo(500 / 650 - 1, 12);
    expect(isLiquidatable(l, (p) => (p.stock ? move - 1e-9 : 0))).toBe(true);
    expect(isLiquidatable(l, (p) => (p.stock ? move + 0.001 : 0))).toBe(false);
  });

  it("counts non-stock collateral as unaffected", () => {
    const l = loan("a", [usd(800)], [
      { mint: "nvda", value: 1000, stock: NVDA },
      { mint: "usdc", value: 500, lt: 90 },
    ]);
    expect(liquidationMove(l)).toBeCloseTo((800 - 450) / 650 - 1, 12);
  });

  it("returns null when stock drops alone cannot liquidate the loan", () => {
    const l = loan("a", [usd(100)], [
      { mint: "nvda", value: 1000, stock: NVDA },
      { mint: "usdc", value: 500, lt: 90 },
    ]);
    expect(liquidationMove(l)).toBeNull();
  });

  it("returns 0 for a loan that is already past its threshold", () => {
    expect(liquidationMove(loan("a", [usd(700)], [{ mint: "nvda", value: 1000, stock: NVDA }]))).toBe(0);
  });

  it("uses borrow-factor adjusted debt", () => {
    expect(liquidationMove(loan("a", [usd(300, 2)], [{ mint: "nvda", value: 1000, stock: NVDA }]))).toBeCloseTo(600 / 650 - 1, 12);
  });

  it("lets stock-denominated debt fall with the stock", () => {
    const l = loan("a", [{ mint: "tsla", value: 200, bf: 2, stock: TSLA }, usd(100)], [{ mint: "nvda", value: 1000, stock: NVDA }]);
    const move = liquidationMove(l)!;
    expect(move).toBeCloseTo(100 / (650 - 400) - 1, 12);
    expect(isLiquidatable(l, (p) => (p.stock ? move - 1e-9 : 0))).toBe(true);
    expect(isLiquidatable(l, (p) => (p.stock ? move + 0.001 : 0))).toBe(false);
  });

  it("returns null when stock debt outweighs stock capacity and the loan is healthy now", () => {
    const l = loan("a", [{ mint: "tsla", value: 400, bf: 2, stock: TSLA }], [
      { mint: "nvda", value: 1000, stock: NVDA },
      { mint: "usdc", value: 1000, lt: 90 },
    ]);
    expect(liquidationMove(l)).toBeNull();
  });
});

describe("liquidationCurve", () => {
  it("accumulates loans as the drop deepens", () => {
    const loans = [loan("near", [usd(600)], [{ mint: "nvda", value: 1000, stock: NVDA }]), loan("far", [usd(300)], [{ mint: "nvda", value: 1000, stock: NVDA }])];
    const curve = liquidationCurve(loans, 60);
    expect(curve[0]).toEqual({ dropPct: 0, loans: 0, debtUsd: 0, stockCollateralUsd: 0 });
    expect(curve[7]).toMatchObject({ loans: 0 });
    expect(curve[8]).toMatchObject({ loans: 1, debtUsd: 600, stockCollateralUsd: 1000 });
    expect(curve[53]).toMatchObject({ loans: 1 });
    expect(curve[54]).toMatchObject({ loans: 2, debtUsd: 900 });
    for (let i = 1; i < curve.length; i++) expect(curve[i].debtUsd).toBeGreaterThanOrEqual(curve[i - 1].debtUsd);
  });
});

describe("scenarioImpact", () => {
  it("applies each stock's own move and leaves others flat", () => {
    const loans = [loan("nvda-loan", [usd(600)], [{ mint: "nvda", value: 1000, stock: NVDA }]), loan("tsla-loan", [usd(600)], [{ mint: "tsla", value: 1000, stock: TSLA }])];
    expect(scenarioImpact(loans, new Map([["nvda", -0.1], ["tsla", 0.02]]))).toEqual({ loans: 1, debtUsd: 600, stockCollateralUsd: 1000 });
  });

  it("treats a stock without a move as flat", () => {
    expect(scenarioImpact([loan("a", [usd(600)], [{ mint: "nvda", value: 1000, stock: NVDA }])], new Map()).loans).toBe(0);
  });
});

describe("buildLoans", () => {
  const data = (obligations: KaminoMarketData["obligations"], groups = new Map()): KaminoMarketData => ({
    market: { address: "mkt", name: "xStocks Market" },
    reserves: [
      reserve({ address: "rN", mint: "nvda", name: "NVDAx", decimals: 8, priceUsd: 130, liquidityPerCollateral: 2, liquidationThresholdPct: 65, borrowFactorPct: 225 }),
      reserve({ address: "rU", mint: "usdc", name: "USDC", decimals: 6, priceUsd: 1, liquidationThresholdPct: 90, borrowFactorPct: 100, cumulativeBorrowRate: (RATE * 110n) / 100n }),
    ],
    obligations,
    elevationGroups: groups,
  });
  const stocks = new Map([["nvda", NVDA]]);

  it("values collateral through the exchange rate and accrues debt to the reserve's current rate", () => {
    const loans = buildLoans(
      data([{ address: "o1", owner: "w", elevationGroup: 0, deposits: [{ reserve: "rN", collateralAmount: 500_000_000n }], borrows: [{ reserve: "rU", borrowedAmount: 400e6, cumulativeBorrowRate: RATE }] }]),
      stocks,
    );
    expect(loans).toHaveLength(1);
    expect(loans[0].collateral[0].valueUsd).toBeCloseTo(10 * 130, 6);
    expect(loans[0].debtUsd).toBeCloseTo(440, 6);
    expect(loans[0].debts[0]).toMatchObject({ mint: "usdc", borrowFactor: 1, stock: null });
  });

  it("uses the elevation group threshold and ignores borrow factor inside a group", () => {
    const loans = buildLoans(
      data(
        [{ address: "o1", owner: "w", elevationGroup: 2, deposits: [{ reserve: "rN", collateralAmount: 100_000_000n }], borrows: [{ reserve: "rN", borrowedAmount: 1e7, cumulativeBorrowRate: RATE }] }],
        new Map([[2, { id: 2, liquidationThresholdPct: 80 }]]),
      ),
      stocks,
    );
    expect(loans[0].collateral[0].liquidationThresholdPct).toBe(80);
    expect(loans[0].debts[0]).toMatchObject({ borrowFactor: 1, stock: NVDA });
  });

  it("skips a loan whose elevation group is not configured", () => {
    const built = buildLoans(
      data([{ address: "o1", owner: "w", elevationGroup: 9, deposits: [{ reserve: "rN", collateralAmount: 100_000_000n }], borrows: [{ reserve: "rU", borrowedAmount: 1e6, cumulativeBorrowRate: RATE }] }]),
      stocks,
    );
    expect(built).toEqual([]);
  });

  it("skips loans without stock collateral, without debt, or with an unknown reserve", () => {
    const borrow = { reserve: "rU", borrowedAmount: 1, cumulativeBorrowRate: RATE };
    const built = buildLoans(
      data([
        { address: "usdc-only", owner: "w", elevationGroup: 0, deposits: [{ reserve: "rU", collateralAmount: 1_000_000n }], borrows: [borrow] },
        { address: "no-debt", owner: "w", elevationGroup: 0, deposits: [{ reserve: "rN", collateralAmount: 1_000_000n }], borrows: [] },
        { address: "unknown", owner: "w", elevationGroup: 0, deposits: [{ reserve: "rX", collateralAmount: 1_000_000n }], borrows: [borrow] },
      ]),
      stocks,
    );
    expect(built).toEqual([]);
  });
});

describe("collateralExposure and nearestLoans", () => {
  const loans = [
    loan("a", [usd(600)], [{ mint: "nvda", value: 1000, stock: NVDA }]),
    loan("b", [usd(300)], [
      { mint: "nvda", value: 500, stock: NVDA },
      { mint: "tsla", value: 800, stock: TSLA },
    ]),
    loan("c", [usd(50)], [{ mint: "nvda", value: 1000, stock: NVDA }]),
  ];

  it("sums stock collateral per mint", () => {
    expect(collateralExposure(loans).map((e) => [e.mint, e.valueUsd, e.loans])).toEqual([
      ["nvda", 2500, 3],
      ["tsla", 800, 1],
    ]);
  });

  it("orders loans from closest to liquidation and filters dust", () => {
    const nearest = nearestLoans(loans, 5, 100);
    expect(nearest.map((n) => n.address)).toEqual(["a", "b"]);
    expect(nearest[1].collateral).toEqual(["TSLAx", "NVDAx"]);
  });
});
