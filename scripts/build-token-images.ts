import { readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { z } from "zod";
import type { Asset } from "@/lib/domain/types";
import { serverEnv } from "@/lib/env";
import { COINGECKO_BASE_URL } from "@/lib/sources/coingecko/client";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const registry = JSON.parse(readFileSync(resolve(root, "src/data/registry.json"), "utf8")) as Asset[];
const outputPath = resolve(root, "src/data/token-images.json");

const marketsSchema = z.array(z.object({ id: z.string(), image: z.string().nullish() }));
const coinSchema = z.object({ image: z.object({ small: z.string().nullish(), large: z.string().nullish() }).nullish() });
const jupiterSchema = z.array(z.object({ id: z.string(), icon: z.string().nullish() }));

const PAGE = 100;
const JUPITER_BATCH = 50;

function usable(url: string | null | undefined): url is string {
  return typeof url === "string" && url.startsWith("https://") && !url.includes("missing_");
}

async function getJson(url: string, headers: Record<string, string> = {}): Promise<unknown> {
  const response = await fetch(url, { headers, signal: AbortSignal.timeout(30_000) });
  if (!response.ok) throw new Error(`${new URL(url).host} returned ${response.status}`);
  return response.json();
}

async function main() {
  const tokens = registry.flatMap((asset) => asset.tokens);
  const images = new Map<string, string>();
  const apiKey = serverEnv().COINGECKO_API_KEY;

  const coinIds = [...new Set(tokens.map((token) => token.coinId).filter((id) => !id.startsWith("jupiter:")))];
  for (let i = 0; i < coinIds.length; i += PAGE) {
    const ids = coinIds.slice(i, i + PAGE).join(",");
    const rows = marketsSchema.parse(
      await getJson(`${COINGECKO_BASE_URL}/coins/markets?vs_currency=usd&per_page=${PAGE}&ids=${ids}`, { "x-cg-pro-api-key": apiKey }),
    );
    for (const row of rows) if (usable(row.image)) images.set(row.id, row.image.replace("/large/", "/small/"));
  }
  for (const coinId of coinIds.filter((id) => !images.has(id))) {
    const raw = await getJson(`${COINGECKO_BASE_URL}/coins/${encodeURIComponent(coinId)}?localization=false&tickers=false&market_data=false&community_data=false&developer_data=false`, {
      "x-cg-pro-api-key": apiKey,
    }).catch(() => null);
    if (!raw) continue;
    const coin = coinSchema.parse(raw);
    const image = coin.image?.small ?? coin.image?.large;
    if (usable(image)) images.set(coinId, image);
  }
  const fromCoinGecko = images.size;

  const missing = tokens.filter((token) => !images.has(token.coinId));
  for (let i = 0; i < missing.length; i += JUPITER_BATCH) {
    const batch = missing.slice(i, i + JUPITER_BATCH);
    const rows = jupiterSchema.parse(await getJson(`https://lite-api.jup.ag/tokens/v2/search?query=${batch.map((t) => t.mint).join(",")}`));
    const byMint = new Map(rows.map((row) => [row.id, row.icon]));
    for (const token of batch) {
      const icon = byMint.get(token.mint);
      if (usable(icon)) images.set(token.coinId, icon);
    }
  }

  const sorted = Object.fromEntries([...images].sort(([a], [b]) => (a < b ? -1 : 1)));
  writeFileSync(outputPath, `${JSON.stringify(sorted, null, 2)}\n`);
  const without = tokens.filter((token) => !images.has(token.coinId));
  console.log(`Images for ${images.size} of ${coinIds.length} coins (CoinGecko ${fromCoinGecko}, Jupiter ${images.size - fromCoinGecko})`);
  console.log(`Without image: ${without.length}`, without.slice(0, 20).map((t) => `${t.coinId} (${t.issuerName})`));
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : "Image build failed");
  process.exit(1);
});
