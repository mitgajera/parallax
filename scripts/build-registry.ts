import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { serverEnv } from "@/lib/env";
import { createCoinGeckoClient } from "@/lib/sources/coingecko/client";
import { buildRegistryWithReport } from "@/lib/sources/coingecko/registry";

const outputPath = resolve(dirname(fileURLToPath(import.meta.url)), "../src/data/registry.json");

function countBy<T>(items: T[], key: (item: T) => string): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const item of items) counts[key(item)] = (counts[key(item)] ?? 0) + 1;
  return Object.fromEntries(Object.entries(counts).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));
}

const client = createCoinGeckoClient({ apiKey: serverEnv().COINGECKO_API_KEY, timeoutMs: 30_000 });

async function main() {
  const startedAt = Date.now();
  const report = await buildRegistryWithReport(client);
  const { assets } = report;
  if (report.failedRwaIds.length > 0) {
    throw new Error(`Registry not written: ${report.failedRwaIds.length} RWA fetches failed: ${report.failedRwaIds.join(", ")}`);
  }

  mkdirSync(dirname(outputPath), { recursive: true });
  writeFileSync(outputPath, `${JSON.stringify(assets, null, 2)}\n`);

  const tokens = assets.flatMap((a) => a.tokens);
  const nullRefs = assets.filter((a) => a.referenceSymbol === null);
  console.log(`Wrote ${assets.length} assets with ${tokens.length} Solana tokens to src/data/registry.json`);
  console.log("Assets by class:", countBy(assets, (a) => a.assetClass));
  console.log("Solana tokens by issuer:", countBy(tokens, (t) => t.issuerName));
  console.log(`Null referenceSymbol: ${nullRefs.length}`, countBy(nullRefs, (a) => a.assetClass));
  console.log(`  ${nullRefs.map((a) => a.rwaId).join(", ")}`);
  console.log(`Discovered Solana coins: ${report.discoveredSolanaCoins}, RWA detail fetches: ${report.rwaFetches}`);
  console.log(`Unlinked Solana coins (no RWA found): ${report.unlinkedSolanaCoins.length}`);
  for (const coin of report.unlinkedSolanaCoins) console.log(`  ${coin.coinId} (${coin.issuerId}): ${coin.name}`);
  console.log(`Invalid mints skipped: ${report.invalidMints.length}`);
  for (const bad of report.invalidMints) console.log(`  ${bad.rwaId} ${bad.coinId}`);
  console.log(`CoinGecko calls: ${client.callCount} in ${((Date.now() - startedAt) / 1000).toFixed(1)}s`);
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : "Registry build failed");
  console.error(`CoinGecko calls: ${client.callCount}`);
  process.exit(1);
});
