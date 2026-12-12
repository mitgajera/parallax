import type { Asset, AssetClass, DriftReason, MarketHoliday } from "@/lib/domain/types";
import { usEquitySession } from "@/lib/session/us-equity";
import { isWalletAddress } from "@/lib/trade/validate";
import { ALERT_COOLDOWN_MS, ALERT_SNAPSHOT_MAX_AGE_MS, MAX_THRESHOLD_BPS, MIN_THRESHOLD_BPS } from "./model";

export const MAX_HELD = 50;
export const DEFAULT_TIME_ZONE = "America/New_York";
export const DIGEST_LEAD_MS = 15 * 60 * 1000;
export const DIGEST_CUTOFF_MS = 2 * 60 * 1000;
export const MAX_FIRES_PER_MESSAGE = 10;

export type FollowDirection = "discount" | "premium" | "both";

export interface QuietHours {
  start: number;
  end: number;
}

export interface ChatRule {
  chatId: number;
  thresholdBps: number;
  direction: FollowDirection;
  quiet: QuietHours | null;
  timeZone: string;
}

export interface FollowState {
  chatId: number;
  rwaId: string;
  armed: boolean;
  lastFiredAt: number | null;
}

export interface CompanyToken {
  mint: string;
  rwaId: string;
  ticker: string;
  name: string;
  assetClass: AssetClass;
  tokenSymbol: string;
  issuerName: string;
  gapPct: number | null;
  verdict: "premium" | "drift" | null;
  driftReason: DriftReason | null;
  marketOpen: boolean;
  liquidityUsd: number | null;
  tokenPriceUsd: number;
  referencePrice: number | null;
  observedAt: number;
}

export interface FollowFire {
  follow: FollowState;
  token: CompanyToken;
}

export interface FollowEvaluation {
  fire: FollowFire[];
  rearm: FollowState[];
}

export function parseCommand(text: string): { command: string; args: string[] } | null {
  const match = /^\/([a-z]+)(?:@\w+)?((?:\s+\S+){0,3})\s*$/i.exec(text.trim());
  if (!match) return null;
  return { command: match[1].toLowerCase(), args: match[2].trim() ? match[2].trim().split(/\s+/) : [] };
}

export type Parsed<T> = { ok: true; value: T } | { ok: false; error: string };

const DIRECTION_WORDS: Record<string, FollowDirection> = {
  below: "discount",
  discount: "discount",
  above: "premium",
  premium: "premium",
  both: "both",
};

export function parseThreshold(args: string[]): Parsed<{ bps: number; direction: FollowDirection | null }> {
  const usage = `Send /threshold followed by basis points from ${MIN_THRESHOLD_BPS} to ${MAX_THRESHOLD_BPS}, for example /threshold 50 or /threshold 50 below.`;
  if (args.length < 1 || args.length > 2 || !/^\d{1,4}$/.test(args[0])) return { ok: false, error: usage };
  const bps = Number(args[0]);
  if (bps < MIN_THRESHOLD_BPS || bps > MAX_THRESHOLD_BPS) return { ok: false, error: usage };
  if (args.length === 1) return { ok: true, value: { bps, direction: null } };
  const direction = DIRECTION_WORDS[args[1].toLowerCase()];
  return direction ? { ok: true, value: { bps, direction } } : { ok: false, error: "Direction must be below, above or both." };
}

export function parseToggle(args: string[]): Parsed<boolean> {
  const word = args.length === 1 ? args[0].toLowerCase() : "";
  if (word === "on") return { ok: true, value: true };
  if (word === "off") return { ok: true, value: false };
  return { ok: false, error: "Send on or off." };
}

export function parseWalletArg(args: string[]): Parsed<string | null> {
  const usage = "Send /wallet followed by a Solana wallet address, or /wallet off.";
  if (args.length !== 1) return { ok: false, error: usage };
  if (args[0].toLowerCase() === "off") return { ok: true, value: null };
  return isWalletAddress(args[0]) ? { ok: true, value: args[0] } : { ok: false, error: "That is not a valid Solana wallet address." };
}

export function isTimeZone(value: string): boolean {
  if (!/^[A-Za-z][A-Za-z0-9_+\-/]{0,63}$/.test(value)) return false;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: value });
    return true;
  } catch {
    return false;
  }
}

export function parseQuiet(args: string[]): Parsed<{ quiet: QuietHours; timeZone: string | null } | null> {
  const usage = "Send /quiet with hours from 0 to 23, for example /quiet 22-7 or /quiet 22-7 Europe/Berlin. /quiet off ends quiet hours.";
  if (args.length === 1 && args[0].toLowerCase() === "off") return { ok: true, value: null };
  if (args.length < 1 || args.length > 2) return { ok: false, error: usage };
  const match = /^(\d{1,2})-(\d{1,2})$/.exec(args[0]);
  if (!match) return { ok: false, error: usage };
  const start = Number(match[1]);
  const end = Number(match[2]);
  if (start > 23 || end > 23 || start === end) return { ok: false, error: usage };
  if (args.length === 2 && !isTimeZone(args[1])) return { ok: false, error: "Unknown time zone. Use a name like America/New_York or Europe/London." };
  return { ok: true, value: { quiet: { start, end }, timeZone: args[1] ?? null } };
}

function withinOneEdit(a: string, b: string): boolean {
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  let j = 0;
  let edits = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) {
      i++;
      j++;
      continue;
    }
    if (++edits > 1) return false;
    if (a.length > b.length) i++;
    else if (b.length > a.length) j++;
    else {
      i++;
      j++;
    }
  }
  return edits + (a.length - i) + (b.length - j) <= 1;
}

function firstWord(name: string): string {
  return name.toUpperCase().split(/[^A-Z0-9]+/).find(Boolean) ?? "";
}

function suggestions(wanted: string, eligible: Asset[]): string {
  if (wanted.length < 2) return "";
  const close = eligible.filter((asset) => {
    const ticker = asset.ticker.toUpperCase();
    return ticker.startsWith(wanted) || firstWord(asset.name).startsWith(wanted) || (wanted.length >= 3 && withinOneEdit(ticker, wanted));
  });
  const tickers = [...new Set(close.map((asset) => asset.ticker))].sort().slice(0, 3);
  return tickers.length > 0 ? ` Did you mean ${tickers.join(", ")}?` : "";
}

export function resolveCompany(arg: string | undefined, assets: Asset[], command = "follow"): Parsed<Asset> {
  const raw = arg?.replace(/^\$/, "");
  if (!raw || !/^[A-Za-z0-9.-]{1,15}$/.test(raw)) return { ok: false, error: `Send a ticker, for example /${command} NVDA.` };
  const wanted = raw.toUpperCase();
  const eligible = assets.filter((asset) => asset.referenceSymbol !== null && asset.tokens.length > 0);
  const byTicker = eligible.filter((asset) => asset.ticker.toUpperCase() === wanted);
  const bySymbol = eligible.filter((asset) => asset.tokens.some((token) => token.symbol.toUpperCase() === wanted));
  const matches = byTicker.length > 0 ? byTicker : bySymbol.length > 0 ? bySymbol : eligible.filter((asset) => firstWord(asset.name) === wanted);
  if (matches.length === 1) return { ok: true, value: matches[0] };
  if (matches.length > 1) return { ok: false, error: `${wanted} matches more than one company. Use the stock ticker.` };
  return { ok: false, error: `${wanted} is not a verified company on Parallax.${suggestions(wanted, eligible)}` };
}

export function localHour(now: number, timeZone: string): number {
  const hour = new Intl.DateTimeFormat("en-US", { timeZone, hour: "2-digit", hourCycle: "h23" }).formatToParts(new Date(now)).find((part) => part.type === "hour");
  return Number(hour?.value ?? 0);
}

export function inQuietHours(now: number, quiet: QuietHours | null, timeZone: string): boolean {
  if (!quiet) return false;
  const hour = localHour(now, timeZone);
  return quiet.start < quiet.end ? hour >= quiet.start && hour < quiet.end : hour >= quiet.start || hour < quiet.end;
}

export function digestOpenAt(now: number, holidays: MarketHoliday[]): number | null {
  const openAt = usEquitySession(now, holidays).nextOpenAt;
  return now >= openAt - DIGEST_LEAD_MS && now < openAt - DIGEST_CUTOFF_MS ? openAt : null;
}

type TokenState = "met" | "not_met" | "unknown";

function meets(gapPct: number, thresholdBps: number, direction: FollowDirection): boolean {
  const threshold = thresholdBps / 100;
  if (direction === "discount") return gapPct <= -threshold;
  if (direction === "premium") return gapPct >= threshold;
  return Math.abs(gapPct) >= threshold;
}

export function isFresh(token: CompanyToken, now: number): boolean {
  return now - token.observedAt <= ALERT_SNAPSHOT_MAX_AGE_MS && token.observedAt <= now + 60_000;
}

function tokenState(token: CompanyToken, rule: ChatRule, now: number): TokenState {
  if (!isFresh(token, now)) return "unknown";
  if (!token.marketOpen) return "not_met";
  if (token.verdict !== "premium" || token.gapPct === null) return "unknown";
  return meets(token.gapPct, rule.thresholdBps, rule.direction) ? "met" : "not_met";
}

export function evaluateFollows(input: {
  chats: Map<number, ChatRule>;
  follows: FollowState[];
  tokens: Map<string, CompanyToken[]>;
  now: number;
}): FollowEvaluation {
  const { chats, follows, tokens, now } = input;
  const fire: FollowFire[] = [];
  const rearm: FollowState[] = [];
  for (const follow of follows) {
    const rule = chats.get(follow.chatId);
    if (!rule) continue;
    const states = (tokens.get(follow.rwaId) ?? []).map((token) => ({ token, state: tokenState(token, rule, now) }));
    const met = states.filter((entry) => entry.state === "met").map((entry) => entry.token);
    if (met.length === 0) {
      if (!follow.armed && states.some((entry) => entry.state === "not_met")) rearm.push(follow);
      continue;
    }
    if (!follow.armed) continue;
    if (follow.lastFiredAt !== null && now - follow.lastFiredAt < ALERT_COOLDOWN_MS) continue;
    if (inQuietHours(now, rule.quiet, rule.timeZone)) continue;
    const best = met.sort((a, b) => (b.liquidityUsd ?? 0) - (a.liquidityUsd ?? 0) || Math.abs(b.gapPct!) - Math.abs(a.gapPct!))[0];
    fire.push({ follow, token: best });
  }
  return { fire, rearm };
}

export function describeDirection(direction: FollowDirection): string {
  return direction === "discount" ? "below" : direction === "premium" ? "above" : "above or below";
}

export function bestToken(tokens: CompanyToken[], now: number): CompanyToken | null {
  const usable = tokens
    .filter((token) => isFresh(token, now) && token.gapPct !== null && token.driftReason !== "implausible_gap")
    .sort((a, b) => (b.liquidityUsd ?? 0) - (a.liquidityUsd ?? 0));
  return usable[0] ?? null;
}

export function heldRwaIds(balances: { mint: string; amountRaw: bigint }[], rwaIdOf: (mint: string) => string | undefined): string[] {
  const held = new Set<string>();
  for (const balance of balances) {
    if (balance.amountRaw <= 0n) continue;
    const rwaId = rwaIdOf(balance.mint);
    if (rwaId) held.add(rwaId);
  }
  return [...held].sort().slice(0, MAX_HELD);
}

export function shortAddress(address: string): string {
  return `${address.slice(0, 4)}…${address.slice(-4)}`;
}

export interface WeekendMove {
  ticker: string;
  tokenSymbol: string;
  impliedMovePct: number;
  actualMovePct?: number;
}

