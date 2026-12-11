import type { Asset } from "@/lib/domain/types";

export type PaletteToken = [mint: string, symbol: string, issuer: string];
export type PaletteAsset = [rwaId: string, ticker: string, name: string, tokens: PaletteToken[]];

export interface PaletteItem {
  id: string;
  kind: "page" | "asset" | "trade" | "alert";
  label: string;
  hint: string;
  href: string;
}

export const PAGES: PaletteItem[] = [
  { id: "page:/markets", kind: "page", label: "Markets", hint: "Every tokenized asset vs the real price", href: "/markets" },
  { id: "page:/opportunities", kind: "page", label: "Opportunities", hint: "Gaps that survive costs", href: "/opportunities" },
  { id: "page:/weekend", kind: "page", label: "Weekend Signal", hint: "Weekend moves vs Monday's open", href: "/weekend" },
  { id: "page:/radar", kind: "page", label: "Liquidation Radar", hint: "Kamino loans at risk from an opening gap", href: "/radar" },
  { id: "page:/issuers", kind: "page", label: "Issuer Tracking Score", hint: "Which issuers track best", href: "/issuers" },
  { id: "page:/holdings", kind: "page", label: "Holdings", hint: "Check a wallet for premiums and impostors", href: "/holdings" },
  { id: "page:/alerts", kind: "page", label: "Alerts", hint: "Telegram alerts on tradable gaps", href: "/alerts" },
];

export const MAX_RESULTS = 12;

export function paletteIndex(assets: Asset[]): PaletteAsset[] {
  return assets
    .filter((asset) => asset.referenceSymbol !== null)
    .map((asset) => [asset.rwaId, asset.ticker, asset.name, asset.tokens.map((token): PaletteToken => [token.mint, token.symbol, token.issuerName])]);
}

function normalize(text: string): string {
  return text.toLowerCase().replace(/[^a-z0-9]/g, "");
}

function rank(query: string, fields: string[]): number {
  let best = -1;
  for (const [index, field] of fields.entries()) {
    const value = normalize(field);
    if (!value) continue;
    const score = value === query ? 0 : value.startsWith(query) ? 1 : value.includes(query) ? 3 : -1;
    if (score >= 0) {
      const weighted = score + (index > 0 ? 1 : 0);
      if (best < 0 || weighted < best) best = weighted;
    }
  }
  return best;
}

export function searchPalette(query: string, assets: PaletteAsset[]): PaletteItem[] {
  const q = normalize(query);
  if (!q) return PAGES;

  const scored: { item: PaletteItem; score: number; order: number }[] = [];
  let order = 0;
  for (const page of PAGES) {
    const score = rank(q, [page.label, page.hint]);
    if (score >= 0) scored.push({ item: page, score: score + 0.5, order: order++ });
  }
  for (const [rwaId, ticker, name, tokens] of assets) {
    const assetScore = rank(q, [ticker, name]);
    if (assetScore >= 0) {
      scored.push({
        item: { id: `asset:${rwaId}`, kind: "asset", label: `${ticker} · ${name}`, hint: `${tokens.length} on Solana`, href: `/asset/${encodeURIComponent(rwaId)}` },
        score: assetScore,
        order: order++,
      });
    }
    for (const [mint, symbol, issuer] of tokens) {
      const tokenScore = rank(q, [symbol]);
      if (tokenScore < 0 || (assetScore >= 0 && assetScore <= tokenScore)) continue;
      scored.push({
        item: { id: `trade:${mint}`, kind: "trade", label: `Trade ${symbol}`, hint: `${issuer} · ${name}`, href: `/trade/${encodeURIComponent(mint)}` },
        score: tokenScore + 0.2,
        order: order++,
      });
      scored.push({
        item: { id: `alert:${mint}`, kind: "alert", label: `Alert on ${symbol}`, hint: `${issuer} · Telegram`, href: `/alerts?mint=${encodeURIComponent(mint)}` },
        score: tokenScore + 0.4,
        order: order++,
      });
    }
  }
  return scored
    .sort((a, b) => a.score - b.score || a.order - b.order)
    .slice(0, MAX_RESULTS)
    .map((entry) => entry.item);
}
