import { describe, expect, it, vi } from "vitest";
import type { AssetTokenView } from "@/lib/queries/asset";
import { HttpError } from "@/lib/sources/http";
import type { OnchainTrade } from "@/lib/sources/coingecko/onchain";
import { fixture } from "@/lib/sources/coingecko/test-utils";
import { intervalSpec } from "./intervals";
import { parseTrades } from "./logic";
import { type ActivityContext, type ActivityDeps, buildCandles, buildHolders, buildTape, getCandles, type SnapshotBucket, tapeTokens } from "./server";

const X = "Xsc9qvGR1efVDFGLrVsmkzv3qi45LTBjeUKSPmx9qEh";
const HOUR = 3_600_000;

function token(mint: string, issuerName: string, latest: Partial<NonNullable<AssetTokenView["latest"]>> | null): AssetTokenView {
  return {
    mint,
    coinId: mint,
    symbol: issuerName.slice(0, 4).toUpperCase(),
    issuerName,
    latest: latest && {
      observedAt: 0,
      tokenPriceUsd: 100,
      liquidityUsd: 1,
      multiplier: null,
      referencePrice: null,
      referenceObservedAt: null,
      referenceSource: null,
      session: "open",
      gapPct: null,
      verdict: null,
      driftReason: null,
      ...latest,
    },
  };
}

const head = token(X, "xStocks", { tokenPriceUsd: 126.81, multiplier: 1.0028 });
const tradesFixture = fixture<{ data: OnchainTrade[] }>("onchain-token-trades.json").data;
const ohlcv = fixture<{ data: { attributes: { ohlcv_list: [number, number, number, number, number, number][] } } }>("onchain-token-ohlcv.json").data.attributes.ohlcv_list;
const forbidden = () => Promise.reject(new HttpError(403, "x", "403"));

const HOURLY = intervalSpec("1h")!;

function deps(client: Partial<ActivityDeps["client"]>, buckets: SnapshotBucket[] = []): ActivityDeps {
  return {
    client: {
      getTokenTrades: vi.fn(async () => []),
      getTokenOhlcv: vi.fn(async () => []),
      getTokenTopHolders: vi.fn(forbidden),
      getTokenHoldersChart: vi.fn(forbidden),
      ...client,
    },
    loadContext: async () => null,
    loadSnapshots: vi.fn(async () => buckets),
    now: () => 0,
  };
}

function context(over: Partial<ActivityContext> = {}): ActivityContext {
  return { referenceSymbol: "NVDA", tokens: [head], headline: head, ...over };
}

describe("tapeTokens", () => {
  it("puts the headline first, skips unrecorded tokens and caps at three", () => {
    const others = ["A", "B", "C", "D"].map((n) => token(`${n}111111111111111111111111111111111111`, n, {}));
    const ctx = context({ tokens: [others[0], token("Z1111111111111111111111111111111111111111", "Z", null), head, ...others.slice(1)] });
    expect(tapeTokens(ctx).map((t) => t.issuerName)).toEqual(["xStocks", "A", "B"]);
  });
});

describe("buildTape", () => {
  it("prices trades per share and keeps working when one issuer fails", async () => {
    const other = token("B1111111111111111111111111111111111111111", "Backpack", {});
    const getTokenTrades = vi.fn(async (mint: string) => (mint === X ? tradesFixture : Promise.reject(new HttpError(404, "x", "404"))));
    const tape = await buildTape(deps({ getTokenTrades }), context({ tokens: [head, other] }));
    expect(tape.status).toBe("ok");
    if (tape.status !== "ok") return;
    expect(tape.trades).toHaveLength(5);
    expect(tape.trades.every((t) => t.unit === "share" && t.issuerName === "xStocks")).toBe(true);
    const raw = new Map(parseTrades(tradesFixture, { mint: X, symbol: "NVDAX", issuerName: "xStocks" }).map((t) => [t.id, t.tokenPriceUsd]));
    expect(tape.trades.every((t) => t.price === raw.get(t.id))).toBe(true);
    expect(tape.tokens.map((t) => t.issuerName)).toEqual(["xStocks", "Backpack"]);
  });

  it("labels token price when the scale cannot be resolved", async () => {
    const unknown = token(X, "xStocks", { tokenPriceUsd: 40, multiplier: 1 });
    const tape = await buildTape(deps({ getTokenTrades: async () => tradesFixture }), context({ tokens: [unknown], headline: unknown }));
    expect(tape.status === "ok" && tape.trades.every((t) => t.unit === "token")).toBe(true);
  });

  it("reports unsupported only when every call was refused by plan", async () => {
    expect((await buildTape(deps({ getTokenTrades: forbidden }), context())).status).toBe("unsupported");
    expect((await buildTape(deps({ getTokenTrades: () => Promise.reject(new Error("x")) }), context())).status).toBe("unavailable");
    expect((await buildTape(deps({}), context({ tokens: [], headline: null }))).status).toBe("unavailable");
  });
});

describe("buildCandles", () => {
  it("returns per share candles with the reference overlay inside the candle window", async () => {
    const first = ohlcv[ohlcv.length - 1][0] * 1000;
    const hourly = [
      { mint: X, t: first - HOUR, multiplier: 1.0028, referencePrice: 125, open: false },
      { mint: X, t: first, multiplier: 1.0028, referencePrice: 125.57, open: true },
      { mint: "other", t: first, multiplier: null, referencePrice: 1, open: true },
    ];
    const section = await buildCandles(deps({ getTokenOhlcv: async () => ohlcv }, hourly), context(), HOURLY);
    expect(section.status).toBe("ok");
    if (section.status !== "ok") return;
    expect(section.unit).toBe("share");
    expect(section.interval).toBe("1h");
    expect(section.perShareFrom).toBeNull();
    expect(section.candles).toHaveLength(5);
    expect(section.reference).toEqual([{ t: first, price: 125.57, open: true }]);
    expect(section.referenceLabel).toBe("NVDA");
  });

  it("drops the reference overlay when the candle unit is unknown", async () => {
    const odd = token(X, "xStocks", { tokenPriceUsd: 10, multiplier: 1 });
    const hourly = [{ mint: X, t: ohlcv[0][0] * 1000, multiplier: 1, referencePrice: 125, open: true }];
    const section = await buildCandles(deps({ getTokenOhlcv: async () => ohlcv }, hourly), context({ headline: odd, tokens: [odd] }), HOURLY);
    expect(section).toMatchObject({ status: "ok", unit: "token", reference: [], referenceLabel: null });
  });

  it("degrades on failures", async () => {
    expect((await buildCandles(deps({ getTokenOhlcv: forbidden }), context(), HOURLY)).status).toBe("unsupported");
    expect((await buildCandles(deps({ getTokenOhlcv: async () => [] }), context(), HOURLY)).status).toBe("unavailable");
    expect((await buildCandles(deps({}), context({ headline: null }), HOURLY)).status).toBe("unavailable");
  });

  it("requests the interval's timeframe, aggregate and window and reads snapshots from the first candle", async () => {
    const getTokenOhlcv = vi.fn(async () => ohlcv);
    const d = deps({ getTokenOhlcv });
    const section = await buildCandles(d, context(), intervalSpec("4h")!);
    expect(getTokenOhlcv).toHaveBeenCalledWith(X, "hour", { limit: 84, aggregate: 4 });
    expect(d.loadSnapshots).toHaveBeenCalledWith(X, 4 * HOUR, Math.min(...ohlcv.map((r) => r[0] * 1000)));
    expect(section.status === "ok" && section.interval).toBe("4h");
    await buildCandles(d, context(), intervalSpec("5m")!);
    expect(getTokenOhlcv).toHaveBeenLastCalledWith(X, "minute", { limit: 96, aggregate: 5 });
  });

  it("scales by the multiplier recorded in each candle's bucket", async () => {
    const t0 = 1_765_000_000_000 - (1_765_000_000_000 % (4 * HOUR));
    const rows: [number, number, number, number, number, number][] = [
      [t0 / 1000, 400, 400, 400, 400, 1],
      [(t0 + 4 * HOUR) / 1000, 400, 400, 400, 400, 1],
    ];
    const buckets = [
      { mint: X, t: t0, multiplier: 2, referencePrice: null, open: false },
      { mint: X, t: t0 + 4 * HOUR, multiplier: 2.5, referencePrice: null, open: false },
    ];
    const scaled = token(X, "xStocks", { tokenPriceUsd: 160, multiplier: 2.5 });
    const section = await buildCandles(deps({ getTokenOhlcv: async () => rows }, buckets), context({ headline: scaled, tokens: [scaled] }), intervalSpec("4h")!);
    expect(section.status === "ok" && section.candles.map((c) => c.c)).toEqual([200, 160]);
  });

  it("drops candles older than the first recorded multiplier instead of guessing one", async () => {
    const step = 24 * HOUR;
    const t0 = Date.parse("2026-12-01T00:00:00Z");
    const rows: [number, number, number, number, number, number][] = [0, 1, 2, 3].map((d) => [(t0 + d * step) / 1000, 400, 400, 400, 400, 1]);
    const buckets = [{ mint: X, t: t0 + 2 * step, multiplier: 2, referencePrice: 199, open: false }];
    const scaled = token(X, "xStocks", { tokenPriceUsd: 200, multiplier: 2 });
    const section = await buildCandles(deps({ getTokenOhlcv: async () => rows }, buckets), context({ headline: scaled, tokens: [scaled] }), intervalSpec("1d")!);
    expect(section).toMatchObject({ status: "ok", unit: "share", perShareFrom: t0 + 2 * step });
    expect(section.status === "ok" && section.candles.map((c) => [c.t, c.c])).toEqual([
      [t0 + 2 * step, 200],
      [t0 + 3 * step, 200],
    ]);
  });

  it("falls back to token units when no multiplier was recorded in the window", async () => {
    const rows: [number, number, number, number, number, number][] = [[1_765_000_000, 400, 400, 400, 400, 1]];
    const buckets = [{ mint: X, t: 1_765_000_000_000, multiplier: null, referencePrice: 199, open: true }];
    const scaled = token(X, "xStocks", { tokenPriceUsd: 200, multiplier: 2 });
    const section = await buildCandles(deps({ getTokenOhlcv: async () => rows }, buckets), context({ headline: scaled, tokens: [scaled] }), HOURLY);
    expect(section).toMatchObject({ status: "ok", unit: "token", perShareFrom: null, reference: [], referenceLabel: null });
    expect(section.status === "ok" && section.candles[0].c).toBe(400);
  });

  it("caches per mint and interval", async () => {
    const getTokenOhlcv = vi.fn(async () => ohlcv);
    const d = { ...deps({ getTokenOhlcv }), loadContext: async () => context() };
    await getCandles("nvidia-test", intervalSpec("15m")!, d);
    await getCandles("nvidia-test", intervalSpec("15m")!, d);
    await getCandles("nvidia-test", intervalSpec("1d")!, d);
    expect(getTokenOhlcv).toHaveBeenCalledTimes(2);
    expect(getTokenOhlcv).toHaveBeenLastCalledWith(X, "day", { limit: 90, aggregate: 1 });
  });
});

describe("buildHolders", () => {
  const top = fixture<{ data: { attributes: unknown } }>("onchain-top-holders.json").data.attributes;
  const chart = fixture<{ data: { attributes: { token_holders_list: [string, number][] } } }>("onchain-holders-chart.json").data.attributes.token_holders_list;

  it("combines top holders and the holder count history", async () => {
    const section = await buildHolders(deps({ getTokenTopHolders: async () => top as never, getTokenHoldersChart: async () => chart }), context());
    expect(section.status).toBe("ok");
    if (section.status !== "ok") return;
    expect(section.top).toHaveLength(10);
    expect(section.top10Pct).toBeCloseTo(65.37, 2);
    expect(section.count).toBe(chart.at(-1)![1]);
    expect(section.countChange).toBe(chart.at(-1)![1] - chart[0][1]);
    expect(section.updatedAt).toBe(Date.parse("2026-12-11T11:41:12.581Z"));
  });

  it("shows what it has when one endpoint fails and hides when the plan refuses both", async () => {
    const partial = await buildHolders(deps({ getTokenHoldersChart: async () => chart }), context());
    expect(partial).toMatchObject({ status: "ok", top: [], top10Pct: null });
    expect((await buildHolders(deps({}), context())).status).toBe("unsupported");
    expect((await buildHolders(deps({ getTokenTopHolders: () => Promise.reject(new Error("x")) }), context())).status).toBe("unavailable");
  });
});
