export const FLAT_MOVE_THRESHOLD_PCT = 0.05;

export interface WeekendSignalScore {
  impliedMovePct: number;
  actualMovePct: number;
  errorPct: number;
  directionCorrect: boolean;
}

function assertPositive(name: string, value: number): void {
  if (!Number.isFinite(value) || value <= 0) throw new RangeError(`Invalid ${name}: ${value}`);
}

export function moveDirection(movePct: number): -1 | 0 | 1 {
  if (Math.abs(movePct) < FLAT_MOVE_THRESHOLD_PCT) return 0;
  return movePct > 0 ? 1 : -1;
}

export function impliedOpen(input: { fridayClose: number; tokenAtFridayClose: number; tokenNow: number }): number {
  const { fridayClose, tokenAtFridayClose, tokenNow } = input;
  assertPositive("fridayClose", fridayClose);
  assertPositive("tokenAtFridayClose", tokenAtFridayClose);
  assertPositive("tokenNow", tokenNow);
  return (fridayClose * tokenNow) / tokenAtFridayClose;
}

export function scoreWeekendSignal(input: {
  fridayClose: number;
  impliedOpen: number;
  actualOpen: number;
}): WeekendSignalScore {
  const { fridayClose, impliedOpen: implied, actualOpen } = input;
  assertPositive("fridayClose", fridayClose);
  assertPositive("impliedOpen", implied);
  assertPositive("actualOpen", actualOpen);
  const impliedMovePct = (implied / fridayClose - 1) * 100;
  const actualMovePct = (actualOpen / fridayClose - 1) * 100;
  return {
    impliedMovePct,
    actualMovePct,
    errorPct: impliedMovePct - actualMovePct,
    directionCorrect: moveDirection(impliedMovePct) === moveDirection(actualMovePct),
  };
}
