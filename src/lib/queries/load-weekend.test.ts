import { describe, expect, it } from "vitest";
import type { WeekendResult, WeekendSignalData } from "@/lib/queries/weekend";
import { crossedBoundary } from "./load-weekend";
import { WEEKEND_ACTIVE_REVALIDATE_SECONDS, WEEKEND_QUIET_REVALIDATE_SECONDS, weekendRevalidateSeconds } from "./weekend-cache";

const closure = { closeAt: 1_000, openAt: 5_000, closeDate: "2026-12-18", openDate: "2026-12-21" };
const next = { closeAt: 9_000, openAt: 12_000, closeDate: "2026-12-25", openDate: "2026-12-28" };
const weekend = (phase: WeekendResult["phase"]) => ({ closure, phase }) as WeekendResult;
const data = (weekends: WeekendResult[]): WeekendSignalData => ({ weekends, nextClosure: next, now: 2_000 });

describe("crossedBoundary", () => {
  it("keeps the shared copy while no close or open has passed", () => {
    expect(crossedBoundary(data([weekend("live")]), 4_999)).toBe(false);
    expect(crossedBoundary(data([weekend("scored")]), 8_999)).toBe(false);
  });

  it("reads fresh once a live weekend has reached its open", () => {
    expect(crossedBoundary(data([weekend("live")]), 5_000)).toBe(true);
  });

  it("reads fresh once the next close has passed", () => {
    expect(crossedBoundary(data([weekend("scored")]), 9_000)).toBe(true);
  });
});

describe("weekendRevalidateSeconds", () => {
  const H = 3_600_000;
  const at = (closeIn: number | null, weekends: WeekendResult[]): WeekendSignalData => ({
    weekends,
    nextClosure: closeIn === null ? null : { ...next, closeAt: 10 * H + closeIn },
    now: 10 * H,
  });

  it("keeps the short window while a weekend is live or awaiting its open", () => {
    expect(weekendRevalidateSeconds(at(48 * H, [weekend("live")]), 10 * H)).toBe(WEEKEND_ACTIVE_REVALIDATE_SECONDS);
    expect(weekendRevalidateSeconds(at(48 * H, [weekend("awaiting_open")]), 10 * H)).toBe(WEEKEND_ACTIVE_REVALIDATE_SECONDS);
  });

  it("caches longer between weekends but never past the next close", () => {
    expect(weekendRevalidateSeconds(at(48 * H, [weekend("scored")]), 10 * H)).toBe(WEEKEND_QUIET_REVALIDATE_SECONDS);
    expect(weekendRevalidateSeconds(at(600_000, [weekend("scored")]), 10 * H)).toBe(600);
    expect(weekendRevalidateSeconds(at(30_000, [weekend("scored")]), 10 * H)).toBe(WEEKEND_ACTIVE_REVALIDATE_SECONDS);
    expect(weekendRevalidateSeconds(at(null, []), 10 * H)).toBe(WEEKEND_QUIET_REVALIDATE_SECONDS);
  });
});
