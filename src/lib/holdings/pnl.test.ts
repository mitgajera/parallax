import { describe, expect, it } from "vitest";
import { positionPnl, totalPnl, type Fill, type Mark } from "./pnl";

const buy = (shares: number, usd: number, at: number, referencePrice: number | null = null, gapPct: number | null = null): Fill => ({
  side: "buy",
  shares,
  usd,
  referencePrice,
  gapPct,
  at,
});
const sell = (shares: number, usd: number, at: number): Fill => ({ side: "sell", shares, usd, referencePrice: null, gapPct: null, at });
const mark = (over: Partial<Mark> = {}): Mark => ({ heldShares: null, pricePerShareUsd: 110, gapPct: null, ...over });

describe("positionPnl", () => {
  it("prices a single buy at average cost", () => {
    const p = positionPnl([buy(2, 200, 1)], mark({ heldShares: 2 }));
    expect(p.avgCostPerShare).toBe(100);
    expect(p.costBasisUsd).toBe(200);
    expect(p.valueUsd).toBe(220);
    expect(p.unrealizedUsd).toBe(20);
    expect(p.unrealizedPct).toBeCloseTo(10);
    expect(p.realizedUsd).toBe(0);
    expect(p.realizedPct).toBeNull();
  });

  it("averages multiple buys", () => {
    const p = positionPnl([buy(1, 100, 1), buy(3, 420, 2)], mark({ heldShares: 4 }));
    expect(p.avgCostPerShare).toBeCloseTo(130);
    expect(p.unrealizedUsd).toBeCloseTo(440 - 520);
    expect(p.unrealizedPct).toBeCloseTo((-80 / 520) * 100);
  });

  it("realizes a partial sell against the average cost and keeps the rest open", () => {
    const p = positionPnl([buy(2, 200, 1), buy(2, 240, 2), sell(1, 125, 3)], mark({ heldShares: 3 }));
    expect(p.realizedUsd).toBeCloseTo(15);
    expect(p.realizedCostUsd).toBeCloseTo(110);
    expect(p.realizedPct).toBeCloseTo((15 / 110) * 100);
    expect(p.openShares).toBeCloseTo(3);
    expect(p.avgCostPerShare).toBeCloseTo(110);
    expect(p.unrealizedUsd).toBeCloseTo(0);
  });

  it("closes a position fully with a sell and reports no cost basis left", () => {
    const p = positionPnl([buy(2, 200, 1), sell(2, 180, 2)], mark({ heldShares: 0 }));
    expect(p.realizedUsd).toBeCloseTo(-20);
    expect(p.realizedPct).toBeCloseTo(-10);
    expect(p.openShares).toBe(0);
    expect(p.avgCostPerShare).toBeNull();
    expect(p.valueUsd).toBeNull();
    expect(p.premiumMissing).toBe("no_open_shares");
  });

  it("orders fills by time regardless of journal order", () => {
    const p = positionPnl([sell(1, 150, 3), buy(2, 200, 1)], mark({ heldShares: 1 }));
    expect(p.realizedUsd).toBeCloseTo(50);
    expect(p.unmatchedSellShares).toBe(0);
  });

  it("only matches sells against shares bought through the journal", () => {
    const p = positionPnl([buy(1, 100, 1), sell(3, 330, 2)], mark({ heldShares: 0 }));
    expect(p.realizedUsd).toBeCloseTo(10);
    expect(p.realizedCostUsd).toBeCloseTo(100);
    expect(p.unmatchedSellShares).toBeCloseTo(2);
  });

  it("does not count shares held beyond the journal as gains (multiplier growth or outside buys)", () => {
    const p = positionPnl([buy(2, 200, 1, 100, 0)], mark({ heldShares: 2.1, pricePerShareUsd: 100, gapPct: 0 }));
    expect(p.untrackedShares).toBeCloseTo(0.1);
    expect(p.openShares).toBe(2);
    expect(p.valueUsd).toBe(200);
    expect(p.unrealizedUsd).toBe(0);
  });

  it("scales the cost basis down when fewer shares are held than the journal says", () => {
    const p = positionPnl([buy(4, 400, 1)], mark({ heldShares: 1 }));
    expect(p.missingShares).toBe(3);
    expect(p.openShares).toBe(1);
    expect(p.costBasisUsd).toBe(100);
    expect(p.unrealizedUsd).toBeCloseTo(10);
  });

  it("works without a wallet balance (mark only)", () => {
    const p = positionPnl([buy(2, 200, 1)], mark());
    expect(p.openShares).toBe(2);
    expect(p.missingShares).toBe(0);
    expect(p.unrealizedUsd).toBe(20);
  });

  it("leaves unrealized empty without a current price", () => {
    const p = positionPnl([buy(2, 200, 1)], mark({ heldShares: 2, pricePerShareUsd: null }));
    expect(p.valueUsd).toBeNull();
    expect(p.unrealizedUsd).toBeNull();
    expect(p.unrealizedPct).toBeNull();
    expect(p.costBasisUsd).toBe(200);
  });

  it("ignores non-positive fills", () => {
    const p = positionPnl([buy(0, 100, 1), buy(1, 0, 2), buy(1, 100, 3)], mark({ heldShares: 1 }));
    expect(p.openShares).toBe(1);
    expect(p.costBasisUsd).toBe(100);
  });
});

describe("premium split", () => {
  it("splits P&L into stock move, premium change and execution, summing to unrealized", () => {
    const fills = [buy(1, 101.5, 1, 100, 1), buy(1, 102, 2, 100, 1.5)];
    const p = positionPnl(fills, mark({ heldShares: 2, pricePerShareUsd: 109.89, gapPct: -0.1 }));
    const s = p.premium!;
    expect(p.premiumMissing).toBeNull();
    expect(s.entryGapPct).toBeCloseTo(1.25);
    expect(s.nowGapPct).toBe(-0.1);
    const referenceNow = 109.89 / 0.999;
    expect(s.stockMoveUsd).toBeCloseTo((referenceNow - 100) * 1.01 + (referenceNow - 100) * 1.015);
    expect(s.premiumChangeUsd).toBeCloseTo((referenceNow * (-0.1 - 1)) / 100 + (referenceNow * (-0.1 - 1.5)) / 100);
    expect(s.executionUsd).toBeCloseTo(0.5 + 0.5);
    expect(s.stockMoveUsd + s.premiumChangeUsd - s.executionUsd).toBeCloseTo(p.unrealizedUsd!);
  });

  it("attributes a pure premium collapse to the premium, not the stock", () => {
    const p = positionPnl([buy(10, 1020, 1, 100, 2)], mark({ heldShares: 10, pricePerShareUsd: 100, gapPct: 0 }));
    expect(p.premium!.stockMoveUsd).toBeCloseTo(0);
    expect(p.premium!.premiumChangeUsd).toBeCloseTo(-20);
    expect(p.premium!.executionUsd).toBeCloseTo(0);
    expect(p.unrealizedUsd).toBeCloseTo(-20);
  });

  it("keeps the split consistent after a partial sell", () => {
    const p = positionPnl([buy(2, 204, 1, 100, 2), sell(1, 110, 2)], mark({ heldShares: 1, pricePerShareUsd: 105, gapPct: 0 }));
    const s = p.premium!;
    expect(s.entryGapPct).toBeCloseTo(2);
    expect(s.stockMoveUsd + s.premiumChangeUsd - s.executionUsd).toBeCloseTo(p.unrealizedUsd!);
  });

  it("says so when the reference price at entry is missing", () => {
    const p = positionPnl([buy(1, 100, 1, 100, 0), buy(1, 100, 2)], mark({ heldShares: 2, gapPct: 0.5 }));
    expect(p.premium).toBeNull();
    expect(p.premiumMissing).toBe("entry_reference");
    expect(p.unrealizedUsd).toBe(20);
  });

  it("says so when there is no real price now", () => {
    const p = positionPnl([buy(1, 100, 1, 100, 0)], mark({ heldShares: 1, gapPct: null }));
    expect(p.premiumMissing).toBe("now_reference");
  });
});

describe("totalPnl", () => {
  it("sums priced open positions and all realized P&L", () => {
    const a = positionPnl([buy(2, 200, 1)], mark({ heldShares: 2 }));
    const b = positionPnl([buy(1, 100, 1), sell(1, 90, 2)], mark({ heldShares: 0 }));
    const c = positionPnl([buy(1, 100, 1)], mark({ heldShares: 1, pricePerShareUsd: null }));
    const t = totalPnl([a, b, c]);
    expect(t.costBasisUsd).toBe(200);
    expect(t.unrealizedUsd).toBe(20);
    expect(t.unrealizedPct).toBeCloseTo(10);
    expect(t.realizedUsd).toBeCloseTo(-10);
    expect(t.unpriced).toBe(1);
    expect(t.tracked).toBe(3);
  });

  it("has no percentage without a priced cost basis", () => {
    expect(totalPnl([]).unrealizedPct).toBeNull();
  });
});

describe("share rounding", () => {
  it("does not flag tiny balance differences from token decimals", () => {
    const p = positionPnl([buy(0.0959, 6.6, 1)], mark({ heldShares: 0.09589742 }));
    expect(p.missingShares).toBe(0);
    expect(p.untrackedShares).toBe(0);
    expect(p.openShares).toBeCloseTo(0.09589742);
  });
});
