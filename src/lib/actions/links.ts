export function tradeActionPath(mint: string): string {
  return `/api/actions/trade/${encodeURIComponent(mint)}`;
}

export function blinkUrls(origin: string, mint: string): { action: string; blink: string } {
  const action = `${origin}${tradeActionPath(mint)}`;
  return { action, blink: `https://dial.to/?action=${encodeURIComponent(`solana-action:${action}`)}` };
}
