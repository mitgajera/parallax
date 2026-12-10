import { describe, expect, it } from "vitest";
import type { SessionState } from "@/lib/domain/types";
import type { BoardRow } from "@/lib/queries/board";
import {
  DEFAULT_FILTERS,
  classCounts,
  filterGroups,
  groupByAsset,
  applyFilters,
  biggestRealGaps,
  isFiltered,
  listIssuers,
  noTradableGapsCopy,
  paramsFromRecord,
  parseFilters,
  serializeFilters,
} from "./board-model";

function row(overrides: Partial<BoardRow>): BoardRow {
  return {
    mint: `mint-${overrides.ticker ?? "X"}-${overrides.issuerName ?? "xStocks"}`,
    rwaId: `rwa-${overrides.ticker ?? "X"}`,
    assetName: "Example Corp",
    ticker: "X",
    assetClass: "stock",
    tokenSymbol: "Xx",
    issuerName: "xStocks",
    image: null,
    observedAt: 0,
    tokenPriceUsd: 100,
    liquidityUsd: 1000,
    referenceSymbol: "X",
    referencePrice: 100,
    referenceObservedAt: 0,
    session: "open",
    gapPct: 0.5,
    verdict: "premium",
    driftReason: null,
    ...overrides,
  };
}

const ROWS: BoardRow[] = [
  row({ ticker: "NVDA", assetName: "NVIDIA", issuerName: "xStocks", liquidityUsd: 5000, gapPct: -1.2 }),
  row({ ticker: "TSLA", assetName: "Tesla", issuerName: "Ondo", liquidityUsd: 9000, gapPct: 0.3 }),
  row({ ticker: "SPY", assetName: "SPDR S&P 500", assetClass: "etf", issuerName: "xStocks", liquidityUsd: 2000, gapPct: 4, verdict: "drift", driftReason: "market_closed" }),
  row({ ticker: "PAXG", assetName: "Pax Gold", assetClass: "commodity", tokenSymbol: "PAXG", issuerName: "Paxos", liquidityUsd: null, gapPct: null, verdict: null }),
  row({ ticker: "AAPL", assetName: "Apple", issuerName: "Ondo", liquidityUsd: 7000, gapPct: 2.5 }),
];

const ISSUERS = ["Ondo", "Paxos", "xStocks"];

describe("parseFilters", () => {
  it("returns defaults for an empty query string", () => {
    expect(parseFilters(new URLSearchParams(), ISSUERS)).toEqual(DEFAULT_FILTERS);
  });

  it("reads valid values", () => {
    const params = new URLSearchParams("class=etf&issuer=Ondo&q=%20tes%20&sort=gap");
    expect(parseFilters(params, ISSUERS)).toEqual({ assetClass: "etf", issuer: "Ondo", query: "tes", sort: "gap", includeThin: false });
  });

  it("falls back on unknown class, sort and issuer", () => {
    const params = new URLSearchParams("class=bonds&issuer=Nobody&sort=volume");
    expect(parseFilters(params, ISSUERS)).toEqual(DEFAULT_FILTERS);
  });

  it("reads a Next searchParams record and ignores repeated keys", () => {
    const params = paramsFromRecord({ class: "stock", issuer: ["Ondo", "Paxos"], sort: undefined });
    expect(parseFilters(params, ISSUERS)).toEqual({ ...DEFAULT_FILTERS, assetClass: "stock" });
  });

  it("caps the search length", () => {
    const params = new URLSearchParams({ q: "a".repeat(500) });
    expect(parseFilters(params, ISSUERS).query).toHaveLength(64);
  });
});

describe("serializeFilters", () => {
  it("omits defaults", () => {
    expect(serializeFilters(DEFAULT_FILTERS)).toBe("");
  });

  it("round-trips through parseFilters", () => {
    const filters = { assetClass: "commodity" as const, issuer: "Paxos", query: "gold & co", sort: "ticker" as const, includeThin: true };
    expect(parseFilters(new URLSearchParams(serializeFilters(filters)), ISSUERS)).toEqual(filters);
  });

  it("drops whitespace-only search", () => {
    expect(serializeFilters({ ...DEFAULT_FILTERS, query: "   " })).toBe("");
  });
});

describe("isFiltered", () => {
  it("ignores sort", () => {
    expect(isFiltered({ ...DEFAULT_FILTERS, sort: "gap" })).toBe(false);
  });

  it("detects class, issuer and query", () => {
    expect(isFiltered({ ...DEFAULT_FILTERS, assetClass: "etf" })).toBe(true);
    expect(isFiltered({ ...DEFAULT_FILTERS, issuer: "Ondo" })).toBe(true);
    expect(isFiltered({ ...DEFAULT_FILTERS, query: "nv" })).toBe(true);
  });
});

describe("listIssuers", () => {
  it("returns unique issuers in alphabetical order", () => {
    expect(listIssuers(ROWS)).toEqual(ISSUERS);
  });
});

describe("applyFilters", () => {
  const tickers = (rows: BoardRow[]) => rows.map((r) => r.ticker);

  it("sorts by liquidity with missing liquidity last", () => {
    expect(tickers(applyFilters(ROWS, DEFAULT_FILTERS))).toEqual(["TSLA", "AAPL", "NVDA", "SPY", "PAXG"]);
  });

  it("sorts by absolute gap with missing gaps last", () => {
    expect(tickers(applyFilters(ROWS, { ...DEFAULT_FILTERS, sort: "gap" }))).toEqual(["SPY", "AAPL", "NVDA", "TSLA", "PAXG"]);
  });

  it("sorts by ticker", () => {
    expect(tickers(applyFilters(ROWS, { ...DEFAULT_FILTERS, sort: "ticker" }))).toEqual(["AAPL", "NVDA", "PAXG", "SPY", "TSLA"]);
  });

  it("filters by asset class and issuer together", () => {
    expect(tickers(applyFilters(ROWS, { ...DEFAULT_FILTERS, assetClass: "stock", issuer: "Ondo" }))).toEqual(["TSLA", "AAPL"]);
  });

  it("searches ticker and name case-insensitively", () => {
    expect(tickers(applyFilters(ROWS, { ...DEFAULT_FILTERS, query: "nvd" }))).toEqual(["NVDA"]);
    expect(tickers(applyFilters(ROWS, { ...DEFAULT_FILTERS, query: "  GOLD " }))).toEqual(["PAXG"]);
  });

  it("returns nothing when no row matches", () => {
    expect(applyFilters(ROWS, { ...DEFAULT_FILTERS, query: "zzz" })).toEqual([]);
  });

  it("does not mutate the input", () => {
    const before = tickers(ROWS);
    applyFilters(ROWS, { ...DEFAULT_FILTERS, sort: "ticker" });
    expect(tickers(ROWS)).toEqual(before);
  });
});

describe("biggestRealGaps", () => {
  it("keeps only tradable rows, largest absolute gap first", () => {
    expect(biggestRealGaps(ROWS).map((r) => r.ticker)).toEqual(["AAPL", "NVDA", "TSLA"]);
  });

  it("never includes drift, even with the largest gap", () => {
    expect(biggestRealGaps(ROWS).some((r) => r.verdict === "drift")).toBe(false);
  });

  it("respects the limit", () => {
    expect(biggestRealGaps(ROWS, 2)).toHaveLength(2);
  });

  it("returns an empty list when nothing is tradable", () => {
    expect(biggestRealGaps(ROWS.filter((r) => r.verdict !== "premium"))).toEqual([]);
  });
});

describe("noTradableGapsCopy", () => {
  const HOUR = 60 * 60 * 1000;
  const session = (s: SessionState["session"]): SessionState => ({
    session: s,
    closedReason: s === "closed" ? "overnight" : null,
    isHalfDay: false,
    nextOpenAt: 3 * HOUR + 5 * 60 * 1000,
    nextCloseAt: s === "open" ? 2 * HOUR : null,
    asOf: 0,
  });

  it("explains drift and the time to open when the market is closed", () => {
    expect(noTradableGapsCopy(session("closed"), 0)).toBe(
      "The US market is closed, so stock and ETF gaps below are drift. Opens in 3h 5m.",
    );
  });

  it("names pre-market and after hours", () => {
    expect(noTradableGapsCopy(session("pre"), 0)).toContain("in pre-market");
    expect(noTradableGapsCopy(session("post"), 0)).toContain("in after hours");
  });

  it("blames stale data while the market is open", () => {
    expect(noTradableGapsCopy(session("open"), 0)).toBe("Every gap below is stale or missing a live reference price.");
  });

  it("never claims tradability without market status", () => {
    expect(noTradableGapsCopy(null, 0)).toContain("no gap is shown as tradable");
  });
});

describe("groupByAsset", () => {
  const nvda = [
    row({ ticker: "NVDA", issuerName: "xStocks", liquidityUsd: 40_000, gapPct: -0.2, image: "https://img/nvda.png" }),
    row({ ticker: "NVDA", issuerName: "Ondo", liquidityUsd: 10_000, gapPct: 1.4 }),
    row({ ticker: "NVDA", issuerName: "Backpack", liquidityUsd: 2_000, gapPct: 9, verdict: "drift", driftReason: "stale_token" }),
  ];
  const groups = groupByAsset([...nvda, row({ ticker: "TINY", liquidityUsd: 500, gapPct: 0.4 })]);

  it("makes one entry per company with the most liquid token first", () => {
    expect(groups.map((group) => group.ticker)).toEqual(["NVDA", "TINY"]);
    const [group] = groups;
    expect(group.tokens.map((token) => token.issuerName)).toEqual(["xStocks", "Ondo", "Backpack"]);
    expect(group.lead.issuerName).toBe("xStocks");
    expect(group.liquidityUsd).toBe(52_000);
    expect(group.image).toBe("https://img/nvda.png");
  });

  it("picks the largest tradable gap as the best, ignoring drift", () => {
    expect(groups[0].best.issuerName).toBe("Ondo");
  });

  it("hides thin companies unless asked, and filters the watchlist", () => {
    const none = new Set<string>();
    expect(filterGroups(groups, DEFAULT_FILTERS, none).map((group) => group.ticker)).toEqual(["NVDA"]);
    expect(filterGroups(groups, { ...DEFAULT_FILTERS, includeThin: true }, none)).toHaveLength(2);
    expect(filterGroups(groups, { ...DEFAULT_FILTERS, assetClass: "watchlist", includeThin: true }, new Set(["rwa-TINY"])).map((group) => group.ticker)).toEqual(["TINY"]);
    expect(classCounts(groups, DEFAULT_FILTERS, new Set(["rwa-NVDA"]))).toEqual({ all: 1, stock: 1, etf: 0, commodity: 0, watchlist: 1 });
  });

  it("finds a company by any of its issuers", () => {
    expect(filterGroups(groups, { ...DEFAULT_FILTERS, query: "backpack" }, new Set())).toHaveLength(1);
  });
});
