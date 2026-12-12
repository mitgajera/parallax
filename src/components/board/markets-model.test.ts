import { describe, expect, it } from "vitest";
import type { BoardRow } from "@/lib/queries/board";
import { groupByAsset } from "./board-model";
import { type CompanyFilters, filterCompanies, liveCompany, liveMints, noGapLabel, sections, shownGap, tabCounts, toCompany, tokenPerShare, withLive } from "./markets-model";
import { packHourly, unpackHourly } from "./gap-chart-geometry";

function row(overrides: Partial<BoardRow>): BoardRow {
  return {
    mint: `mint-${overrides.rwaId ?? "x"}-${overrides.issuerName ?? "xStocks"}`,
    rwaId: "x",
    assetName: "Example Corp",
    ticker: "X",
    assetClass: "stock",
    tokenSymbol: "Xx",
    issuerName: "xStocks",
    image: null,
    observedAt: 0,
    tokenPriceUsd: 101,
    liquidityUsd: 50_000,
    referenceSymbol: "X",
    referencePrice: 100,
    referenceObservedAt: 0,
    session: "open",
    gapPct: 1,
    verdict: "premium",
    driftReason: null,
    ...overrides,
  };
}

const BASE: CompanyFilters = { tab: "all", query: "", issuers: new Set(), direction: null, minGap: 0, tradableOnly: false, thin: false, ordering: "liquidity" };
const companies = (rows: BoardRow[]) => groupByAsset(rows).map(toCompany);

describe("shownGap and tokenPerShare", () => {
  it("prices the token per share from the reference and the gap", () => {
    expect(tokenPerShare(row({ referencePrice: 200, gapPct: -2.5 }))).toBeCloseTo(195);
  });

  it("hides implausible, listed and missing gaps", () => {
    expect(shownGap(row({ verdict: "drift", driftReason: "implausible_gap", gapPct: 80 }))).toBeNull();
    expect(shownGap(row({ listedAs: "ABC" }))).toBeNull();
    expect(shownGap(row({ gapPct: null, verdict: null }))).toBeNull();
    expect(tokenPerShare(row({ gapPct: null, verdict: null }))).toBeNull();
  });

  it("labels pre-IPO and suspicious rows instead of showing a gap", () => {
    expect(noGapLabel(row({ rwaId: "openai-pre-ipo", gapPct: null, verdict: null }))).toBe("Pre-IPO");
    expect(noGapLabel(row({ verdict: "drift", driftReason: "implausible_gap" }))).toBe("Check");
    expect(noGapLabel(row({ gapPct: null, verdict: null }))).toBe("No reference");
  });
});

describe("filterCompanies", () => {
  const list = companies([
    row({ rwaId: "a", ticker: "A", assetName: "Alpha", gapPct: 2, liquidityUsd: 90_000 }),
    row({ rwaId: "b", ticker: "B", assetName: "Beta", gapPct: -0.6, verdict: "drift", driftReason: "market_closed", liquidityUsd: 80_000, issuerName: "Ondo Finance" }),
    row({ rwaId: "c", ticker: "C", assetName: "Gamma", gapPct: 0.2, liquidityUsd: 1_000 }),
    row({ rwaId: "d", ticker: "D", assetName: "Delta", gapPct: null, verdict: null, liquidityUsd: 70_000, assetClass: "etf" }),
  ]);
  const ids = (filters: Partial<CompanyFilters>, watch: string[] = []) => filterCompanies(list, { ...BASE, ...filters }, new Set(watch)).map((c) => c.rwaId);

  it("hides thin companies unless asked and keeps them in the watchlist", () => {
    expect(ids({})).toEqual(["a", "b", "d"]);
    expect(ids({ thin: true })).toEqual(["a", "b", "d", "c"]);
    expect(ids({ tab: "watchlist" }, ["c"])).toEqual(["c"]);
  });

  it("filters by direction, minimum gap and tradability, skipping missing gaps", () => {
    expect(ids({ direction: "up" })).toEqual(["a"]);
    expect(ids({ direction: "down" })).toEqual(["b"]);
    expect(ids({ minGap: 1 })).toEqual(["a"]);
    expect(ids({ tradableOnly: true })).toEqual(["a"]);
  });

  it("filters by any selected issuer and by class", () => {
    expect(ids({ issuers: new Set(["Ondo Finance"]) })).toEqual(["b"]);
    expect(ids({ tab: "etf" })).toEqual(["d"]);
  });

  it("orders by most above and most below real with missing gaps last", () => {
    expect(ids({ ordering: "prem" })).toEqual(["a", "b", "d"]);
    expect(ids({ ordering: "disc" })).toEqual(["b", "a", "d"]);
  });

  it("counts tabs within the liquidity scope and the watchlist on its own", () => {
    expect(tabCounts(list, false, new Set(["c"]))).toEqual({ all: 3, stock: 2, etf: 1, commodity: 0, watchlist: 1 });
  });

  it("groups by direction in first-seen order", () => {
    expect(sections(filterCompanies(list, BASE, new Set()), "dir").map((s) => [s.key, s.companies.length])).toEqual([
      ["Token above real ▲", 1],
      ["Token below real ▼", 1],
      ["No reference price", 1],
    ]);
  });
});

describe("packHourly", () => {
  it("round-trips hourly points and leaves missing hours out", () => {
    const packed = packHourly([
      { hour: 10, gap: 0.123, open: true },
      { hour: 13, gap: -1.5, open: false },
    ]);
    expect(packed).toEqual({ h: 10, g: [0.12, null, null, -1.5], o: "1000" });
    expect(unpackHourly(packed!).map((p) => [p.t / 3_600_000, p.gap, p.open])).toEqual([
      [10, 0.12, true],
      [13, -1.5, false],
    ]);
  });
});

describe("percent display", () => {
  it("never shows a signed zero or a down arrow for a gap that rounds to zero", async () => {
    const { pct, isUp } = await import("@/components/app/fmt");
    expect(pct(-0.003)).toBe("0.00%");
    expect(isUp(-0.003)).toBe(true);
    expect(pct(-0.006)).toBe("−0.01%");
    expect(isUp(-0.006)).toBe(false);
    expect(pct(1.234)).toBe("+1.23%");
  });
});

describe("live overlay", () => {
  const live = (perShare: number, gapPct: number, tradable: boolean, referencePrice = 100) => ({
    perShare,
    gapPct,
    tradable,
    driftReason: tradable ? null : ("market_closed" as const),
    referencePrice,
  });

  it("overlays the live per-share price, gap and verdict onto a row", () => {
    const next = withLive(row({}), live(102, 2, true));
    expect(next).toMatchObject({ tokenPriceUsd: 102, gapPct: 2, verdict: "premium", driftReason: null, referencePrice: 100 });
    expect(tokenPerShare(next)).toBeCloseTo(102);
    expect(withLive(row({}), live(99, -1, false))).toMatchObject({ verdict: "drift", driftReason: "market_closed" });
  });

  it("keeps the server row when the live value is missing or incomplete", () => {
    const base = row({});
    expect(withLive(base, undefined)).toBe(base);
    expect(withLive(base, { perShare: 101.5, gapPct: null, tradable: null, driftReason: null, referencePrice: null })).toBe(base);
    expect(withLive(base, { perShare: null, gapPct: null, tradable: null, driftReason: null, referencePrice: null })).toBe(base);
  });

  it("updates company aggregates from the server-chosen representative token without reselecting it", () => {
    const [company] = companies([
      row({ mint: "a", issuerName: "A", liquidityUsd: 900_000, gapPct: 0.5 }),
      row({ mint: "b", issuerName: "B", liquidityUsd: 100_000, gapPct: 1.5 }),
    ]);
    expect(company.group.best.mint).toBe("b");
    const next = liveCompany(company, new Map([["a", live(110, 10, true)], ["b", live(100.2, 0.2, false)]]));
    expect(next.group.best.mint).toBe("b");
    expect(next.gap).toBe(0.2);
    expect(next.tradable).toBe(false);
    expect(next.tok).toBeCloseTo(100.2);
    expect(next.group.tokens.find((token) => token.mint === "a")?.gapPct).toBe(10);
    expect(liveCompany(company, new Map())).toBe(company);
  });

  it("polls expanded tokens and each row's representative token, capped", () => {
    const list = companies([
      row({ rwaId: "p", mint: "p1", liquidityUsd: 900_000 }),
      row({ rwaId: "p", mint: "p2", issuerName: "Other", liquidityUsd: 10_000 }),
      row({ rwaId: "q", mint: "q1" }),
    ]);
    expect(liveMints(list, new Set(), 100).sort()).toEqual(["p1", "q1"]);
    expect(liveMints(list, new Set(["p"]), 100).sort()).toEqual(["p1", "p2", "q1"]);
    expect(liveMints(list, new Set(["p"]), 2)).toHaveLength(2);
  });
});
