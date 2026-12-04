import { describe, expect, it } from "vitest";
import type { LadderRow } from "@/lib/trade/types";
import {
  defaultSizeUsd,
  isActionable,
  ladderRowAt,
  segmentBox,
  sideCopy,
  tradeHref,
  waterfallScale,
  waterfallSegments,
} from "./opportunity-model";

const row = (sizeUsd: number, netPct: number, grossPct = 2, entryCostPct = 0.3, exitCostPct = 0.4): LadderRow => ({
  sizeUsd,
  grossPct,
  entryCostPct,
  exitCostPct,
  netPct,
});

describe("sideCopy", () => {
  it("describes each side in plain language", () => {
    expect(sideCopy("buy_token")).toEqual({ title: "Buy token below real price", ticketSide: "buy" });
    expect(sideCopy("sell_token")).toEqual({ title: "Sell token above real price", ticketSide: "sell" });
  });
});

describe("defaultSizeUsd", () => {
  const ladder = [row(5000, 0.2), row(100, 1.2), row(1000, 0.8), row(20000, -0.5)];

  it("picks the largest ladder size within the max good size", () => {
    expect(defaultSizeUsd({ ladder, maxSizeUsd: 5000 })).toBe(5000);
    expect(defaultSizeUsd({ ladder, maxSizeUsd: 4000 })).toBe(1000);
  });

  it("falls back to the smallest size when nothing is good", () => {
    expect(defaultSizeUsd({ ladder, maxSizeUsd: null })).toBe(100);
    expect(defaultSizeUsd({ ladder, maxSizeUsd: 50 })).toBe(100);
  });

  it("returns null for an empty ladder", () => {
    expect(defaultSizeUsd({ ladder: [], maxSizeUsd: 1000 })).toBeNull();
  });
});

describe("ladderRowAt", () => {
  it("finds an exact size or returns null", () => {
    const ladder = [row(100, 1), row(1000, 0.5)];
    expect(ladderRowAt(ladder, 1000)?.netPct).toBe(0.5);
    expect(ladderRowAt(ladder, 500)).toBeNull();
  });
});

describe("waterfallSegments", () => {
  it("steps gross down through both costs and ends on the reported net", () => {
    const segments = waterfallSegments(row(1000, 1.28, 2, 0.3, 0.4));
    expect(segments.map((segment) => segment.key)).toEqual(["gross", "entry", "exit", "net"]);
    expect(segments[0]).toMatchObject({ fromPct: 0, toPct: 2, valuePct: 2 });
    expect(segments[1].fromPct).toBe(2);
    expect(segments[1].toPct).toBeCloseTo(1.7, 12);
    expect(segments[1].valuePct).toBe(-0.3);
    expect(segments[2].fromPct).toBeCloseTo(1.7, 12);
    expect(segments[2].toPct).toBeCloseTo(1.3, 12);
    expect(segments[3]).toMatchObject({ fromPct: 0, toPct: 1.28, valuePct: 1.28 });
  });

  it("handles costs that exceed the gross gap", () => {
    const segments = waterfallSegments(row(20000, -0.9, 0.5, 0.6, 0.8));
    expect(segments[2].toPct).toBeCloseTo(-0.9, 12);
    const scale = waterfallScale(segments);
    expect(scale.minPct).toBeCloseTo(-0.9, 12);
    expect(scale.maxPct).toBe(0.5);
  });
});

describe("waterfallScale and segmentBox", () => {
  it("always includes zero and maps segments into 0 to 100", () => {
    const segments = waterfallSegments(row(1000, 1.28, 2, 0.3, 0.4));
    const scale = waterfallScale(segments);
    expect(scale).toEqual({ minPct: 0, maxPct: 2 });
    expect(segmentBox(segments[0], scale)).toEqual({ leftPct: 0, widthPct: 100 });
    const entry = segmentBox(segments[1], scale);
    expect(entry.leftPct).toBeCloseTo(85, 9);
    expect(entry.widthPct).toBeCloseTo(15, 9);
  });

  it("avoids dividing by zero for an all-zero ladder", () => {
    const segments = waterfallSegments(row(100, 0, 0, 0, 0));
    expect(waterfallScale(segments)).toEqual({ minPct: 0, maxPct: 1 });
  });

  it("places negative values left of zero", () => {
    const segments = waterfallSegments(row(100, -1, 1, 1, 1));
    const scale = waterfallScale(segments);
    const net = segmentBox(segments[3], scale);
    expect(net.leftPct).toBeCloseTo(0, 9);
    expect(net.widthPct).toBeCloseTo(50, 9);
  });
});

describe("isActionable", () => {
  it("requires a net edge at or above the threshold", () => {
    expect(isActionable(row(100, 0.1), 0.1)).toBe(true);
    expect(isActionable(row(100, 0.09), 0.1)).toBe(false);
    expect(isActionable(row(100, Number.NaN), 0.1)).toBe(false);
    expect(isActionable(null, 0.1)).toBe(false);
  });
});

describe("tradeHref", () => {
  it("links to the ticket with side and size", () => {
    expect(tradeHref({ mint: "AbC123", side: "sell_token" }, 1000)).toBe("/trade/AbC123?side=sell&size=1000");
    expect(tradeHref({ mint: "AbC123", side: "buy_token" }, null)).toBe("/trade/AbC123?side=buy");
  });
});
