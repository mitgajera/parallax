import { formatNyTime, formatPct, formatUsd } from "@/lib/format";
import type { Tone } from "@/lib/verdict";
import { NOISE_BAND_PCT } from "./gauge-scale";

export type GaugeMark = "in_focus" | "premium" | "discount" | "drift" | "none";
export type GapArrow = "up_right" | "down_left" | null;

export interface GaugeReadout {
  tokenPriceUsd: number | null;
  realPriceUsd: number | null;
  refAt: number | null;
  session: string | null;
}

export interface GaugeHeading {
  title: string;
  note: string | null;
}

const SESSION_LABEL: Record<string, string> = {
  open: "OPEN",
  pre: "PRE-MARKET",
  post: "AFTER HOURS",
  closed: "CLOSED",
};

export const DRIFT_TITLE = "Drift vs fair value (estimate)";

export function gaugeMark(input: { gapPct: number | null; tradable: boolean; tone: Tone }): GaugeMark {
  const { gapPct, tradable, tone } = input;
  if (gapPct === null || !Number.isFinite(gapPct) || tone === "none") return "none";
  if (!tradable) return "drift";
  if (Math.abs(gapPct) < NOISE_BAND_PCT) return "in_focus";
  return gapPct > 0 ? "premium" : "discount";
}

export function gapArrow(gapPct: number | null): GapArrow {
  if (gapPct === null || !Number.isFinite(gapPct) || Math.abs(gapPct) < NOISE_BAND_PCT) return null;
  return gapPct > 0 ? "up_right" : "down_left";
}

export function sessionLabel(session: string | null): string {
  if (!session) return "SESSION N/A";
  return SESSION_LABEL[session] ?? session.toUpperCase();
}

export function readoutSegments(input: { gapPct: number | null; tradable: boolean; readout: GaugeReadout }): string[] {
  const { gapPct, tradable, readout } = input;
  return [
    gapPct === null ? "gap n/a" : formatPct(gapPct),
    `token ${formatUsd(readout.tokenPriceUsd)}`,
    `${tradable ? "real" : "fair"} ${formatUsd(readout.realPriceUsd)}`,
    readout.refAt === null ? "ref n/a" : `ref ${formatNyTime(readout.refAt)}`,
    sessionLabel(readout.session),
  ];
}

export function gaugeHeading(input: {
  tradable: boolean;
  tone: Tone;
  label: string;
  detail: string;
  opensIn: string | null;
}): GaugeHeading {
  const { tradable, tone, label, detail, opensIn } = input;
  if (tradable) return { title: label, note: detail };
  if (tone === "drift" && label === "Drift") {
    return { title: DRIFT_TITLE, note: opensIn ? `Opens in ${opensIn}` : detail };
  }
  return { title: label, note: detail };
}

export function gaugeAriaLabel(input: { ticker: string; heading: GaugeHeading; segments: string[] | null; tradable: boolean }): string {
  const { ticker, heading, segments, tradable } = input;
  const parts = [`${ticker} parallax gauge`, heading.title];
  if (heading.note) parts.push(heading.note);
  if (segments) parts.push(segments.join(", "));
  if (!tradable) parts.push("Not tradable");
  return `${parts.join(". ")}.`;
}
