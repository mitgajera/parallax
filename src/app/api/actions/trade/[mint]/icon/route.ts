import registry from "@/data/registry.json";
import { findListing } from "@/lib/actions/trade";
import type { Asset } from "@/lib/domain/types";
import { loadAssetPage } from "@/lib/queries/load-asset";
import { fallbackCard, renderCard } from "@/lib/share/card";
import { assetCard } from "@/lib/share/content";
import { clientIp, createIpRateLimiter } from "@/lib/trade/rate-limit";

const limiter = createIpRateLimiter({ capacity: 30, refillPerMinute: 30 });

export async function GET(request: Request, context: { params: Promise<{ mint: string }> }): Promise<Response> {
  if (!limiter.take(clientIp(request.headers))) return new Response("Too many requests", { status: 429 });
  const { mint } = await context.params;
  const listing = findListing(registry as Asset[], mint);
  if (!listing) return new Response("Unknown token", { status: 404 });
  const result = await loadAssetPage(listing.asset.rwaId);
  if (result.status !== "ok") return fallbackCard("Tokenized vs real");
  return renderCard(assetCard(result.data.asset, result.data.tokens.filter((token) => token.mint === mint)));
}
