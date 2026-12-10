import { imageForMint } from "@/lib/token-images";
import { clientIp, createIpRateLimiter } from "@/lib/trade/rate-limit";

const REQUESTS_PER_MINUTE = 600;
const limiter = createIpRateLimiter({ capacity: REQUESTS_PER_MINUTE, refillPerMinute: REQUESTS_PER_MINUTE });

export async function GET(request: Request, context: { params: Promise<{ mint: string }> }): Promise<Response> {
  if (!limiter.take(clientIp(request.headers))) return new Response(null, { status: 429 });
  const { mint } = await context.params;
  const image = imageForMint(mint);
  if (!image) return new Response(null, { status: 404, headers: { "cache-control": "public, max-age=3600, s-maxage=86400" } });
  return new Response(null, {
    status: 308,
    headers: { location: image, "cache-control": "public, max-age=86400, s-maxage=604800, immutable" },
  });
}
