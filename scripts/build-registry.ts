import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { heliusApiKey, serverEnv } from "@/lib/env";
import { readProgramAccounts } from "@/lib/registry/accounts";
import { listBackpackStocks } from "@/lib/registry/backpack";
import { heliusRegistrySources } from "@/lib/registry/onchain";
import { supplementRegistry } from "@/lib/registry/supplement-run";
import { createCoinGeckoClient } from "@/lib/sources/coingecko/client";
import overrides from "@/data/reference-overrides.json";
import { applyReferenceOverrides, buildRegistryWithReport, type ReferenceOverrides } from "@/lib/sources/coingecko/registry";
import { createFinnhubClient } from "@/lib/sources/finnhub/client";
import { createJupiterClient } from "@/lib/sources/jupiter/client";
import { createRateLimiter } from "@/lib/sources/rate-limit";
import { readMintAuthorities } from "@/lib/sources/solana/mint";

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
  if (report.failedRwaIds.length > 0) {
    throw new Error(`Registry not written: ${report.failedRwaIds.length} RWA fetches failed: ${report.failedRwaIds.join(", ")}`);
  }
  const key = heliusApiKey();
  const helius = key ? heliusRegistrySources({ apiKey: key }) : null;
  const onchainRecords = () =>
    helius
      ? helius.issuerRecords().catch((error: unknown) => {
          console.log(`WARNING onchain enumeration skipped: ${error instanceof Error ? error.message : "failed"}`);
          return [];
        })
      : Promise.resolve([]);
  const supplement = await supplementRegistry(report.assets, {
    jupiter: createJupiterClient({ apiKey: serverEnv().JUPITER_API_KEY }),
    coingecko: client,
    finnhub: createFinnhubClient({ apiKey: serverEnv().FINNHUB_API_KEY, rateLimiter: createRateLimiter(2500) }),
    readAuthorities: (mints) => readMintAuthorities(mints, { rpcUrl: process.env.SOLANA_RPC_URL || undefined }),
    readAccounts: (addresses: string[]) => readProgramAccounts(addresses, { rpcUrl: process.env.SOLANA_RPC_URL || undefined }),
    issuerLists: helius ? [() => listBackpackStocks(undefined, { skipUnnamed: true }), onchainRecords] : [() => listBackpackStocks()],
    readCreations: helius?.readCreations,
  });
  const assets = applyReferenceOverrides(supplement.assets, overrides as ReferenceOverrides);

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
  console.log(`Added (provenance-checked or allowlisted): ${supplement.added.length}, awaiting review: ${supplement.proposed.length}, rejected: ${supplement.rejected.length}`);
  for (const p of supplement.proposed) console.log(`  proposed ${p.symbol} ${p.name} ${p.mint}`);
  for (const warning of supplement.warnings) console.log(`  WARNING ${warning}`);
  for (const r of supplement.rejected) console.log(`  ${r.symbol} ${r.reason}`);
  console.log("Issuer-list tokens by proof:", countBy(supplement.admitted, (a) => `${a.issuerId} ${a.proof}`));
  if (helius) {
    for (const r of helius.reports()) console.log(`Onchain ${r.source} for ${r.issuerId}: ${r.records}, ${r.withSupply} with supply`);
    console.log(`Creator proof not established for ${supplement.unproven.length}, Helius calls: ${helius.stats().calls}`);
  }
  console.log(`Invalid mints skipped: ${report.invalidMints.length}`);
  for (const bad of report.invalidMints) console.log(`  ${bad.rwaId} ${bad.coinId}`);
  console.log(`CoinGecko calls: ${client.callCount} in ${((Date.now() - startedAt) / 1000).toFixed(1)}s`);
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : "Registry build failed");
  console.error(`CoinGecko calls: ${client.callCount}`);
  process.exit(1);
});
