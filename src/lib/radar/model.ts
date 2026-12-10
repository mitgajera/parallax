import type { KaminoMarketData } from "@/lib/sources/kamino/client";

export interface StockCollateralInfo {
  rwaId: string;
  ticker: string;
  symbol: string;
  issuerName: string;
}

export interface CollateralPosition {
  mint: string;
  name: string;
  valueUsd: number;
  liquidationThresholdPct: number;
  stock: StockCollateralInfo | null;
}

export interface DebtPosition {
  mint: string;
  name: string;
  valueUsd: number;
  borrowFactor: number;
  stock: StockCollateralInfo | null;
}

export interface RadarLoan {
  address: string;
  market: string;
  collateral: CollateralPosition[];
  debts: DebtPosition[];
  debtUsd: number;
}

const RATE_PRECISION = 10n ** 12n;

export function accruedFactor(reserveRate: bigint, borrowRate: bigint): number {
  if (borrowRate <= 0n || reserveRate <= borrowRate) return 1;
  return Number((reserveRate * RATE_PRECISION) / borrowRate) / Number(RATE_PRECISION);
}

export function buildLoans(data: KaminoMarketData, stocks: Map<string, StockCollateralInfo>): RadarLoan[] {
  const reserves = new Map(data.reserves.map((reserve) => [reserve.address, reserve]));
  const loans: RadarLoan[] = [];

  for (const obligation of data.obligations) {
    const group = obligation.elevationGroup > 0 ? data.elevationGroups.get(obligation.elevationGroup) : undefined;
    if (obligation.elevationGroup > 0 && !group) continue;
    const collateral: CollateralPosition[] = [];
    const debts: DebtPosition[] = [];
    let complete = true;

    for (const deposit of obligation.deposits) {
      const reserve = reserves.get(deposit.reserve);
      if (!reserve || reserve.priceUsd <= 0) {
        complete = false;
        break;
      }
      const tokens = (Number(deposit.collateralAmount) * reserve.liquidityPerCollateral) / 10 ** reserve.decimals;
      collateral.push({
        mint: reserve.mint,
        name: reserve.name,
        valueUsd: tokens * reserve.priceUsd,
        liquidationThresholdPct: group ? group.liquidationThresholdPct : reserve.liquidationThresholdPct,
        stock: stocks.get(reserve.mint) ?? null,
      });
    }

    for (const borrow of obligation.borrows) {
      const reserve = reserves.get(borrow.reserve);
      if (!reserve || reserve.priceUsd <= 0) {
        complete = false;
        break;
      }
      const amount = (borrow.borrowedAmount * accruedFactor(reserve.cumulativeBorrowRate, borrow.cumulativeBorrowRate)) / 10 ** reserve.decimals;
      debts.push({
        mint: reserve.mint,
        name: reserve.name,
        valueUsd: amount * reserve.priceUsd,
        borrowFactor: group ? 1 : reserve.borrowFactorPct / 100,
        stock: stocks.get(reserve.mint) ?? null,
      });
    }

    const debtUsd = debts.reduce((sum, debt) => sum + debt.valueUsd, 0);
    if (!complete || debtUsd <= 0 || !collateral.some((position) => position.stock && position.valueUsd > 0)) continue;
    loans.push({ address: obligation.address, market: data.market.name, collateral, debts, debtUsd });
  }
  return loans;
}

export type MoveFor = (position: { mint: string; stock: StockCollateralInfo | null }) => number;

export function isLiquidatable(loan: RadarLoan, moveFor: MoveFor): boolean {
  const debt = loan.debts.reduce((sum, position) => sum + position.valueUsd * (1 + moveFor(position)) * position.borrowFactor, 0);
  const capacity = loan.collateral.reduce((sum, position) => sum + position.valueUsd * (1 + moveFor(position)) * (position.liquidationThresholdPct / 100), 0);
  return debt >= capacity;
}

export function liquidationMove(loan: RadarLoan): number | null {
  let stockCapacity = 0;
  let otherCapacity = 0;
  for (const position of loan.collateral) {
    const capacity = position.valueUsd * (position.liquidationThresholdPct / 100);
    if (position.stock) stockCapacity += capacity;
    else otherCapacity += capacity;
  }
  let stockDebt = 0;
  let otherDebt = 0;
  for (const position of loan.debts) {
    const adjusted = position.valueUsd * position.borrowFactor;
    if (position.stock) stockDebt += adjusted;
    else otherDebt += adjusted;
  }
  const sensitivity = stockCapacity - stockDebt;
  if (sensitivity <= 0) return otherDebt + stockDebt >= otherCapacity + stockCapacity ? 0 : null;
  const move = (otherDebt - otherCapacity) / sensitivity - 1;
  return move <= -1 ? null : Math.min(move, 0);
}

export function stockCollateralUsd(loan: RadarLoan): number {
  return loan.collateral.reduce((sum, position) => sum + (position.stock ? position.valueUsd : 0), 0);
}

export interface CurvePoint {
  dropPct: number;
  loans: number;
  debtUsd: number;
  stockCollateralUsd: number;
}

export const CURVE_MAX_DROP_PCT = 40;

export function liquidationCurve(loans: RadarLoan[], maxDropPct = CURVE_MAX_DROP_PCT): CurvePoint[] {
  const moves = loans.map((loan) => ({ loan, move: liquidationMove(loan) }));
  const points: CurvePoint[] = [];
  for (let dropPct = 0; dropPct <= maxDropPct; dropPct++) {
    let count = 0;
    let debtUsd = 0;
    let collateralUsd = 0;
    for (const { loan, move } of moves) {
      if (move === null || move < -dropPct / 100 - 1e-12) continue;
      count++;
      debtUsd += loan.debtUsd;
      collateralUsd += stockCollateralUsd(loan);
    }
    points.push({ dropPct, loans: count, debtUsd, stockCollateralUsd: collateralUsd });
  }
  return points;
}

export interface ScenarioResult {
  loans: number;
  debtUsd: number;
  stockCollateralUsd: number;
}

export function scenarioImpact(loans: RadarLoan[], moveByMint: Map<string, number>): ScenarioResult {
  const moveFor: MoveFor = (position) => (position.stock ? (moveByMint.get(position.mint) ?? 0) : 0);
  const result: ScenarioResult = { loans: 0, debtUsd: 0, stockCollateralUsd: 0 };
  for (const loan of loans) {
    if (!isLiquidatable(loan, moveFor)) continue;
    result.loans++;
    result.debtUsd += loan.debtUsd;
    result.stockCollateralUsd += stockCollateralUsd(loan);
  }
  return result;
}

export interface CollateralExposure {
  mint: string;
  name: string;
  stock: StockCollateralInfo;
  valueUsd: number;
  loans: number;
}

export function collateralExposure(loans: RadarLoan[]): CollateralExposure[] {
  const byMint = new Map<string, CollateralExposure>();
  for (const loan of loans) {
    for (const position of loan.collateral) {
      if (!position.stock || position.valueUsd <= 0) continue;
      const entry = byMint.get(position.mint) ?? { mint: position.mint, name: position.name, stock: position.stock, valueUsd: 0, loans: 0 };
      entry.valueUsd += position.valueUsd;
      entry.loans++;
      byMint.set(position.mint, entry);
    }
  }
  return [...byMint.values()].sort((a, b) => b.valueUsd - a.valueUsd);
}

export interface NearestLoan {
  address: string;
  market: string;
  debtUsd: number;
  stockCollateralUsd: number;
  movePct: number;
  collateral: string[];
}

export function nearestLoans(loans: RadarLoan[], limit: number, minDebtUsd = 0): NearestLoan[] {
  return loans
    .map((loan) => ({ loan, move: liquidationMove(loan) }))
    .filter((entry): entry is { loan: RadarLoan; move: number } => entry.move !== null && entry.loan.debtUsd >= minDebtUsd)
    .sort((a, b) => b.move - a.move || b.loan.debtUsd - a.loan.debtUsd)
    .slice(0, limit)
    .map(({ loan, move }) => ({
      address: loan.address,
      market: loan.market,
      debtUsd: loan.debtUsd,
      stockCollateralUsd: stockCollateralUsd(loan),
      movePct: move * 100,
      collateral: [...loan.collateral].sort((a, b) => b.valueUsd - a.valueUsd).map((position) => position.name),
    }));
}
