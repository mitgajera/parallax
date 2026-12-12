import registry from "@/data/registry.json";
import { findListing } from "@/lib/actions/trade";
import type { Asset } from "@/lib/domain/types";
import { loadAssetPage } from "@/lib/queries/load-asset";
import { cardFrom } from "@/lib/share/card";
import { assetCard, FEATURES, featureCard } from "@/lib/share/content";
import { imageForAsset } from "@/lib/token-images";
import { clientIp, createIpRateLimiter } from "@/lib/trade/rate-limit";

const limiter = createIpRateLimiter({ capacity: 30, refillPerMinute: 30 });

export async function GET(request: Request, context: { params: Promise<{ mint: string }> }): Promise<Response> {
  if (!limiter.take(clientIp(request.headers))) return new Response("Too many requests", { status: 429 });
  const { mint } = await context.params;
  const listing = findListing(registry as Asset[], mint);
  if (!listing) return new Response("Unknown token", { status: 404 });
  return cardFrom(async () => {
    const result = await loadAssetPage(listing.asset.rwaId);
    if (result.status !== "ok") return null;
    const { asset, tokens, history, now } = result.data;
    const token = tokens.find((candidate) => candidate.mint === mint) ?? null;
    return assetCard(asset, imageForAsset(asset.rwaId), tokens, token, history, now);
  }, featureCard(FEATURES.asset));
}
