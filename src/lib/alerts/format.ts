import { formatCompactUsd, formatUsd } from "@/lib/format";
import type { AssetClass, DriftReason, MarketSession } from "@/lib/domain/types";
import { MAX_CALLBACK_DATA_BYTES, type InlineButton, type InlineKeyboard } from "@/lib/sources/telegram";
import type { AlertFire, AlertSubject } from "./model";
import type { CompanyToken, FollowFire, WeekendMove } from "./personal";

export interface BotMessage {
  text: string;
  keyboard?: InlineKeyboard;
}

export interface CardLinks {
  trade: string;
  chart: string;
}

const TOP_ROWS = 8;
export const ATTRIBUTION = "Token data by CoinGecko";
const NEW_YORK = "America/New_York";

const ENTITIES: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" };

export function esc(value: string | number): string {
  return String(value).replace(/[&<>"]/g, (char) => ENTITIES[char]);
}

export const bold = (value: string | number) => `<b>${esc(value)}</b>`;
export const mono = (value: string | number) => `<code>${esc(value)}</code>`;
export const italic = (value: string) => `<i>${esc(value)}</i>`;

function webUrl(url: string): URL | null {
  try {
    const parsed = new URL(url);
    return parsed.protocol === "https:" || parsed.protocol === "http:" ? parsed : null;
  } catch {
    return null;
  }
}

// Telegram rejects URL buttons that are not public https links, so local development falls back to links in the text.
export function isButtonUrl(url: string): boolean {
  const parsed = webUrl(url);
  return parsed !== null && parsed.protocol === "https:" && parsed.hostname !== "localhost" && !parsed.hostname.endsWith(".localhost");
}

export function link(label: string, url: string): string {
  const parsed = webUrl(url);
  return parsed ? `<a href="${esc(parsed.toString())}">${esc(label)}</a>` : esc(label);
}

export function action(text: string, data: string): InlineButton {
  if (new TextEncoder().encode(data).length > MAX_CALLBACK_DATA_BYTES) throw new RangeError("Callback data is too long");
  return { text, callback_data: data };
}

export function links(entries: { label: string; url: string }[]): { row: InlineButton[]; lines: string[] } {
  const row: InlineButton[] = [];
  const lines: string[] = [];
  for (const { label, url } of entries) {
    if (isButtonUrl(url)) row.push({ text: label, url });
    else if (webUrl(url)) lines.push(link(label, url));
  }
  return { row, lines };
}

export function keyboard(...rows: InlineButton[][]): InlineKeyboard | undefined {
  const kept = rows.filter((row) => row.length > 0);
  return kept.length > 0 ? kept : undefined;
}

function chunk<T>(items: T[], size: number): T[][] {
  const rows: T[][] = [];
  for (let i = 0; i < items.length; i += size) rows.push(items.slice(i, i + size));
  return rows;
}

const TICKER_DATA = /^[A-Z0-9.-]{1,15}$/;

export function unfollowButton(ticker: string): InlineButton[] {
  return TICKER_DATA.test(ticker) ? [action(`Unfollow ${ticker}`, `uf:${ticker}`)] : [];
}

export function followButton(ticker: string): InlineButton[] {
  return TICKER_DATA.test(ticker) ? [action(`Follow ${ticker}`, `fl:${ticker}`)] : [];
}

export const MUTE_BUTTON = action("Mute 1 hour", "mute");
export const HELP_BUTTON = action("Help", "help");
export const STATUS_BUTTON = action("My settings", "status");
export const GAPS_BUTTON = action("Gaps now", "gaps");

export function signedPct(value: number): string {
  const rounded = Number(value.toFixed(2));
  if (rounded === 0) return "0.00%";
  return `${rounded > 0 ? "▲ +" : "▼ -"}${Math.abs(rounded).toFixed(2)}%`;
}

function wholeUsd(value: number): string {
  return `$${Math.round(value).toLocaleString("en-US")}`;
}

export function timeEt(at: number): string {
  return `${new Date(at).toLocaleTimeString("en-US", { timeZone: NEW_YORK, hour: "numeric", minute: "2-digit" })} ET`;
}

function marketName(assetClass: AssetClass): string {
  return assetClass === "commodity" ? "Commodity market" : "NYSE";
}

function sessionText(assetClass: AssetClass, session: MarketSession | null): string {
  if (session === null) return "Market session unknown";
  const name = marketName(assetClass);
  if (session === "open") return `${name} open`;
  if (session === "pre") return `${name} pre-market`;
  if (session === "post") return `${name} after hours`;
  return `${name} closed`;
}

const DRIFT_WORDS: Record<DriftReason, string> = {
  market_closed: "market closed",
  pre_market: "pre-market",
  post_market: "after hours",
  stale_reference: "real price stale",
  stale_token: "token price stale",
  implausible_gap: "implausible gap",
  foreign_session: "home market closed",
};

function driftText(reason: DriftReason | null): string {
  return `drift, ${reason ? DRIFT_WORDS[reason] : "not tradable"}`;
}

function isTradable(token: Pick<CompanyToken, "verdict" | "marketOpen" | "gapPct">): boolean {
  return token.verdict === "premium" && token.marketOpen && token.gapPct !== null;
}

function table(rows: string[][]): string {
  const widths: number[] = [];
  for (const row of rows) row.slice(0, -1).forEach((cell, i) => (widths[i] = Math.max(widths[i] ?? 0, [...cell].length)));
  const lines = rows.map((row) =>
    row
      .map((cell, i) => (i < row.length - 1 ? cell + " ".repeat(widths[i] - [...cell].length) : cell))
      .join("  ")
      .trimEnd(),
  );
  return `<pre>${esc(lines.join("\n"))}</pre>`;
}

function topRows(rows: string[][], limit = TOP_ROWS): string[] {
  if (rows.length === 0) return [];
  const extra = rows.length - limit;
  return [table(rows.slice(0, limit)), ...(extra > 0 ? [`+${extra} more`] : [])];
}

interface CardInput {
  ticker: string;
  name: string;
  tokenSymbol: string;
  issuerName: string;
  assetClass: AssetClass;
  gapPct: number;
  tokenPriceUsd: number;
  referencePrice: number | null;
  liquidityUsd: number | null;
  observedAt: number;
}

function gapCard(card: CardInput): string[] {
  const relation = card.gapPct < 0 ? "below" : "above";
  return [
    `${bold(card.ticker)} ${esc(signedPct(card.gapPct))} · ${esc(card.name)}`,
    `${bold(card.tokenSymbol)} (${esc(card.issuerName)}) trades ${esc(Math.abs(card.gapPct).toFixed(2))}% ${relation} real ${esc(card.ticker)}`,
    "",
    `Token ${mono(formatUsd(card.tokenPriceUsd))} per share`,
    card.referencePrice !== null ? `Real ${mono(formatUsd(card.referencePrice))} per share` : "Real price missing",
    `Liquidity ${card.liquidityUsd !== null ? mono(formatCompactUsd(card.liquidityUsd)) : "unknown"}`,
    `${esc(sessionText(card.assetClass, "open"))}, tradable gap · ${esc(timeEt(card.observedAt))}`,
  ];
}

export function alertMessage(fired: AlertFire, subject: AlertSubject, urls: CardLinks): BotMessage {
  const { snapshot, rule, fillableUsd } = fired;
  const lines = gapCard({ ...subject, ...snapshot, gapPct: snapshot.gapPct!, name: subject.name });
  if (fillableUsd !== null && fillableUsd > 0) lines.push(`Positive after costs up to about ${mono(wholeUsd(fillableUsd))}`);
  const buy = rule.direction === "discount";
  if (rule.tradeSizeUsd) {
    lines.push(
      "",
      `Your ${buy ? "buy" : "sell"} order: ${mono(wholeUsd(rule.tradeSizeUsd))} of ${esc(subject.tokenSymbol)}.`,
      `Review and sign in your wallet. Nothing is ${buy ? "bought" : "sold"} automatically.`,
    );
  }
  const { row, lines: fallback } = links([
    { label: rule.tradeSizeUsd ? `Review ${buy ? "buy" : "sell"} order` : "Trade on Parallax", url: urls.trade },
    { label: "View chart", url: urls.chart },
  ]);
  lines.push(...fallback, "", italic(`Alert #${rule.id} · ${ATTRIBUTION} · Not financial advice. /stop ${rule.id} turns it off.`));
  return { text: lines.join("\n"), keyboard: keyboard(row, [action("Turn this alert off", `off:${rule.id}`), MUTE_BUTTON]) };
}

function tokenCard(token: CompanyToken): CardInput {
  return { ...token, gapPct: token.gapPct! };
}

export function followAlertMessage(fires: FollowFire[], urls: (token: CompanyToken) => CardLinks): BotMessage {
  const footer = italic(`${ATTRIBUTION} · Not financial advice. /threshold changes the trigger.`);
  if (fires.length === 1) {
    const { token } = fires[0];
    const { row, lines } = links([
      { label: "Trade on Parallax", url: urls(token).trade },
      { label: "View chart", url: urls(token).chart },
    ]);
    const text = [`${bold("Tradable gap")} on a company you follow`, "", ...gapCard(tokenCard(token)), ...lines, "", footer].join("\n");
    return { text, keyboard: keyboard(row, [...unfollowButton(token.ticker), MUTE_BUTTON]) };
  }
  const first = fires[0].token;
  const lines = [`${bold(`${fires.length} companies you follow have tradable gaps`)}`, `${esc(sessionText(first.assetClass, "open"))} · ${esc(timeEt(first.observedAt))}`, ""];
  const buttons: InlineButton[] = [];
  for (const { token } of fires) {
    lines.push(
      `${bold(token.ticker)} ${esc(signedPct(token.gapPct!))} · ${esc(token.tokenSymbol)} (${esc(token.issuerName)})`,
      `Token ${mono(formatUsd(token.tokenPriceUsd))} vs real ${token.referencePrice !== null ? mono(formatUsd(token.referencePrice)) : "missing"} · liq ${token.liquidityUsd !== null ? mono(formatCompactUsd(token.liquidityUsd)) : "unknown"}`,
    );
    const { row, lines: fallback } = links([{ label: `Trade ${token.ticker}`, url: urls(token).trade }]);
    buttons.push(...row);
    lines.push(...fallback);
  }
  lines.push("", footer);
  return { text: lines.join("\n"), keyboard: keyboard(...chunk(buttons, 2), [MUTE_BUTTON]) };
}

export interface CompanyEntry {
  ticker: string;
  token: CompanyToken | null;
}

function byGap(a: CompanyEntry, b: CompanyEntry): number {
  if (!a.token || !b.token) return a.token ? -1 : b.token ? 1 : a.ticker.localeCompare(b.ticker);
  return Math.abs(b.token.gapPct!) - Math.abs(a.token.gapPct!);
}

export function digestMessage(openAt: number, entries: CompanyEntry[], boardUrl: string): BotMessage {
  const lines = [`${bold("NYSE opens in 15 min")} · ${esc(timeEt(openAt))}`];
  if (entries.length === 0) {
    lines.push("You do not follow any company yet. /follow NVDA adds one.");
  } else {
    lines.push("Token vs last real price. Drift only, not tradable until the open.");
    const rows = [...entries].sort(byGap).map((entry) => (entry.token ? [entry.ticker, signedPct(entry.token.gapPct!), entry.token.tokenSymbol] : [entry.ticker, "no fresh price"]));
    lines.push(...topRows(rows));
  }
  const { row, lines: fallback } = links([{ label: "Open Parallax", url: boardUrl }]);
  lines.push(...fallback, italic(`${ATTRIBUTION} · /digest off stops this message.`));
  return { text: lines.join("\n"), keyboard: keyboard(row) };
}

export function weekendLockedMessage(openAt: number, count: number, mine: WeekendMove[], url: string): BotMessage {
  const day = new Date(openAt).toLocaleDateString("en-US", { timeZone: NEW_YORK, weekday: "long" });
  const lines = [bold("Weekend Signal locked"), `${esc(count)} forecast${count === 1 ? "" : "s"} for the ${esc(day)} open, committed on Solana before the bell.`];
  if (mine.length > 0) {
    lines.push("Your companies, implied move at the open:");
    const rows = [...mine].sort((a, b) => Math.abs(b.impliedMovePct) - Math.abs(a.impliedMovePct)).map((move) => [move.ticker, move.tokenSymbol, signedPct(move.impliedMovePct)]);
    lines.push(...topRows(rows));
  }
  const { row, lines: fallback } = links([{ label: "Proof and method", url }]);
  lines.push(...fallback, italic(`${ATTRIBUTION} · /weekend off stops these messages.`));
  return { text: lines.join("\n"), keyboard: keyboard(row) };
}

export function weekendScoredMessage(summary: { scored: number; directionHits: number; medianAbsErrorPct: number | null }, mine: WeekendMove[], url: string): BotMessage {
  const lines = [bold("Weekend Signal scored"), `Direction right on ${esc(summary.directionHits)} of ${esc(summary.scored)} liquid tokens.`];
  if (summary.medianAbsErrorPct !== null) lines.push(`Median miss ${esc(summary.medianAbsErrorPct.toFixed(2))}%.`);
  const scored = mine.filter((move) => move.actualMovePct !== undefined);
  if (scored.length > 0) {
    lines.push("Your companies, implied vs actual open:");
    const rows = scored.map((move) => [move.ticker, move.tokenSymbol, signedPct(move.impliedMovePct), "vs", signedPct(move.actualMovePct!)]);
    lines.push(...topRows(rows));
  }
  const { row, lines: fallback } = links([{ label: "Full results", url }]);
  lines.push(...fallback, italic(`${ATTRIBUTION} · /weekend off stops these messages.`));
  return { text: lines.join("\n"), keyboard: keyboard(row) };
}

export function gapsMessage(entries: CompanyEntry[], equities: MarketSession | null, now: number, boardUrl: string): BotMessage {
  const lines = [`${bold("Your companies now")} · ${esc(sessionText("stock", equities))} · ${esc(timeEt(now))}`];
  const tradable = (entry: CompanyEntry) => (entry.token && isTradable(entry.token) ? 0 : entry.token ? 1 : 2);
  const rows = [...entries]
    .sort((a, b) => tradable(a) - tradable(b) || byGap(a, b))
    .map((entry) => {
      const token = entry.token;
      if (!token) return [entry.ticker, "no fresh price"];
      return [entry.ticker, signedPct(token.gapPct!), isTradable(token) ? "tradable" : "drift", token.tokenSymbol];
    });
  lines.push(...topRows(rows, 10), "Tradable means the real market is open and both prices are fresh. Drift is not a tradable gap.");
  const { row, lines: fallback } = links([{ label: "Open Parallax", url: boardUrl }]);
  lines.push(...fallback, italic(ATTRIBUTION));
  return { text: lines.join("\n"), keyboard: keyboard(row, [action("Refresh", "gaps")]) };
}

export function priceMessage(
  company: { ticker: string; name: string; assetClass: AssetClass },
  tokens: CompanyToken[],
  session: MarketSession | null,
  now: number,
  urls: (token: CompanyToken) => CardLinks,
  extra: InlineButton[],
): BotMessage {
  const lines = [`${bold(company.ticker)} · ${esc(company.name)}`, `${esc(sessionText(company.assetClass, session))} · ${esc(timeEt(now))}`, ""];
  const sorted = [...tokens].sort((a, b) => (b.liquidityUsd ?? 0) - (a.liquidityUsd ?? 0));
  if (sorted.length === 0) {
    lines.push(`No fresh price for ${esc(company.ticker)} in the last 10 minutes. Parallax shows nothing rather than a stale number.`);
  }
  for (const token of sorted.slice(0, 5)) {
    const label = token.gapPct === null ? "gap unknown" : `${signedPct(token.gapPct)} ${isTradable(token) ? "tradable" : driftText(token.driftReason)}`;
    lines.push(
      `${bold(token.tokenSymbol)} (${esc(token.issuerName)}) ${esc(label)}`,
      `Token ${mono(formatUsd(token.tokenPriceUsd))} vs real ${token.referencePrice !== null ? mono(formatUsd(token.referencePrice)) : "missing"} · liq ${token.liquidityUsd !== null ? mono(formatCompactUsd(token.liquidityUsd)) : "unknown"}`,
    );
  }
  const best = sorted[0];
  const { row, lines: fallback } = best
    ? links([
        ...(isTradable(best) ? [{ label: "Trade on Parallax", url: urls(best).trade }] : []),
        { label: "View chart", url: urls(best).chart },
      ])
    : { row: [], lines: [] };
  lines.push(...fallback, "", italic(`${ATTRIBUTION} · Not financial advice`));
  return { text: lines.join("\n"), keyboard: keyboard(row, extra) };
}

export type TradeVerb = "Bought" | "Sold" | "Received" | "Sent";

export interface WalletTradeLine {
  verb: TradeVerb;
  amount: number;
  shares: number | null;
  tokenSymbol: string;
  ticker: string;
  name: string;
  issuerName: string;
  rwaId: string;
}

export interface WalletTradeInput {
  wallet: string;
  at: number;
  lines: WalletTradeLine[];
  txUrl: string;
  assetUrl(rwaId: string): string;
}

function tokenAmount(value: number): string {
  return value >= 1 ? value.toLocaleString("en-US", { maximumFractionDigits: 4 }) : value.toLocaleString("en-US", { maximumSignificantDigits: 4 });
}

export function walletTradeMessage(input: WalletTradeInput): BotMessage {
  const wallet = `${input.wallet.slice(0, 4)}…${input.wallet.slice(-4)}`;
  const lines: string[] = [];
  for (const line of input.lines) {
    lines.push(
      `${bold(`${line.verb} ${tokenAmount(line.amount)} ${line.tokenSymbol}`)} · ${esc(line.name)} (${esc(line.ticker)})`,
      [`Issuer ${esc(line.issuerName)}`, ...(line.shares !== null ? [`≈ ${esc(tokenAmount(line.shares))} shares`] : [])].join(" · "),
    );
  }
  lines.push(`Wallet ${mono(wallet)} · ${esc(timeEt(input.at))}`);
  const assets = [...new Map(input.lines.map((line) => [line.rwaId, line.ticker])).entries()].slice(0, 3);
  const { row, lines: fallback } = links([...assets.map(([rwaId, ticker]) => ({ label: `View ${ticker} on Parallax`, url: input.assetUrl(rwaId) })), { label: "Solscan", url: input.txUrl }]);
  lines.push(...fallback, "", italic("Activity in your linked wallet · Not financial advice. /wallet off stops these."));
  return { text: lines.join("\n"), keyboard: keyboard(...chunk(row, 2)) };
}
