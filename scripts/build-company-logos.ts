import { readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type { Asset } from "@/lib/domain/types";
import { serverEnv } from "@/lib/env";
import { createFinnhubClient, FINNHUB_MIN_INTERVAL_MS } from "@/lib/sources/finnhub/client";
import { createRateLimiter } from "@/lib/sources/rate-limit";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const registry = JSON.parse(readFileSync(resolve(root, "src/data/registry.json"), "utf8")) as Asset[];
const tokenImages = JSON.parse(readFileSync(resolve(root, "src/data/token-images.json"), "utf8")) as Record<string, string>;
const outputPath = resolve(root, "src/data/company-logos.json");

async function reachable(url: string): Promise<boolean> {
  const response = await fetch(url, { method: "HEAD", signal: AbortSignal.timeout(15_000) }).catch(() => null);
  return response !== null && response.ok && (response.headers.get("content-type") ?? "").startsWith("image/");
}

async function main() {
  const finnhub = createFinnhubClient({ apiKey: serverEnv().FINNHUB_API_KEY, rateLimiter: createRateLimiter(FINNHUB_MIN_INTERVAL_MS) });
  const missing = registry.filter((asset) => asset.referenceSymbol && !asset.tokens.some((token) => tokenImages[token.coinId]));
  const logos = new Map<string, string>();
  for (const [index, asset] of missing.entries()) {
    const profile = await finnhub.getProfile(asset.referenceSymbol as string).catch(() => null);
    if (profile?.logo && (await reachable(profile.logo))) logos.set(asset.rwaId, profile.logo);
    if (index % 50 === 49) console.log(`${index + 1}/${missing.length} checked, ${logos.size} logos`);
  }
  const sorted = Object.fromEntries([...logos].sort(([a], [b]) => (a < b ? -1 : 1)));
  writeFileSync(outputPath, `${JSON.stringify(sorted, null, 2)}\n`);
  const without = missing.filter((asset) => !logos.has(asset.rwaId));
  console.log(`Logos for ${logos.size} of ${missing.length} assets without a token image`);
  console.log(`Still without: ${without.length}`, without.slice(0, 30).map((asset) => asset.ticker));
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : "Logo build failed");
  process.exit(1);
});
