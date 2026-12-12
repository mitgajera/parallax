import { readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import overrides from "@/data/reference-overrides.json";
import type { Asset } from "@/lib/domain/types";
import { heliusApiKey, serverEnv } from "@/lib/env";
import type { AllowEntry, Candidate, SupplementResult } from "@/lib/registry/supplement";
import { readProgramAccounts } from "@/lib/registry/accounts";
import { listBackpackStocks } from "@/lib/registry/backpack";
import { heliusRegistrySources } from "@/lib/registry/onchain";
import { reviewedAllowlist, supplementRegistry, type SupplementDeps } from "@/lib/registry/supplement-run";
import { createCoinGeckoClient } from "@/lib/sources/coingecko/client";
import { applyReferenceOverrides, type ReferenceOverrides } from "@/lib/sources/coingecko/registry";
import { createFinnhubClient } from "@/lib/sources/finnhub/client";
import { createJupiterClient } from "@/lib/sources/jupiter/client";
import { createRateLimiter } from "@/lib/sources/rate-limit";
import { readMintAuthorities } from "@/lib/sources/solana/mint";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const registryPath = resolve(root, "src/data/registry.json");
const allowlistPath = resolve(root, "src/data/jupiter-allowlist.json");
const accept = process.argv.slice(2).filter((arg) => arg !== "--");

function countBy<T>(items: T[], key: (item: T) => string): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const item of items) counts[key(item)] = (counts[key(item)] ?? 0) + 1;
  return counts;
}

async function main() {
  const env = serverEnv();
  const coingecko = createCoinGeckoClient({ apiKey: env.COINGECKO_API_KEY, timeoutMs: 30_000 });
  const allowlist = reviewedAllowlist();
  const current = JSON.parse(readFileSync(registryPath, "utf8")) as Asset[];
  const key = heliusApiKey();
  const helius = key ? heliusRegistrySources({ apiKey: key }) : null;
  let backpackListed = 0;
  const backpackList = async (): Promise<Candidate[]> => {
    const listed = await listBackpackStocks(undefined, { skipUnnamed: helius !== null });
    backpackListed = listed.length;
    return listed;
  };
  const onchainRecords = async (): Promise<Candidate[]> => {
    if (!helius) return [];
    return helius.issuerRecords().catch((error: unknown) => {
      console.log(`WARNING onchain enumeration skipped: ${error instanceof Error ? error.message : "failed"}`);
      return [];
    });
  };
  const deps: SupplementDeps = {
    jupiter: createJupiterClient({ apiKey: env.JUPITER_API_KEY }),
    coingecko,
    finnhub: createFinnhubClient({ apiKey: env.FINNHUB_API_KEY, rateLimiter: createRateLimiter(2500) }),
    readAuthorities: (mints: string[]) => readMintAuthorities(mints, { rpcUrl: process.env.SOLANA_RPC_URL || undefined }),
    readAccounts: (addresses: string[]) => readProgramAccounts(addresses, { rpcUrl: process.env.SOLANA_RPC_URL || undefined }),
    issuerLists: helius ? [backpackList, onchainRecords] : [backpackList],
    allowlist,
    readCreations: helius?.readCreations,
  };
  let result: SupplementResult = await supplementRegistry(current, deps);

  const accepted = result.proposed.filter((p) => accept.includes(p.mint));
  if (accepted.length > 0) {
    for (const p of accepted) allowlist.set(p.mint, { issuerId: p.issuerId, symbol: p.symbol } satisfies AllowEntry);
    const sorted = Object.fromEntries([...allowlist].sort(([a], [b]) => (a < b ? -1 : 1)));
    writeFileSync(allowlistPath, `${JSON.stringify(sorted, null, 2)}\n`);
    result = await supplementRegistry(current, deps);
  }
  const assets = applyReferenceOverrides(result.assets, overrides as ReferenceOverrides);
  writeFileSync(registryPath, `${JSON.stringify(assets, null, 2)}\n`);

  console.log(`Added ${result.added.length} provenance-checked or allowlisted tokens.`);
  for (const p of result.added) console.log(`  ${p.symbol.padEnd(12)} ${p.name} -> ${p.rwaId} (${p.placement})  ${p.mint}`);
  console.log(`Proposed ${result.proposed.length} (review, then rerun with their mints as arguments to accept):`);
  for (const p of result.proposed) console.log(`  ${p.symbol.padEnd(12)} ${p.name} -> ${p.rwaId} (${p.placement})  ${p.mint}`);
  for (const warning of result.warnings) console.log(`WARNING ${warning}`);
  console.log(`Rejected ${result.rejected.length}:`);
  for (const r of result.rejected) console.log(`  ${r.symbol.padEnd(12)} ${r.reason}  ${r.mint}`);
  console.log("Issuer-list tokens by proof:", countBy(result.admitted, (a) => `${a.issuerId} ${a.proof}`));
  if (helius) {
    console.log(`Backpack asset list nominated ${backpackListed} transferable US stock mints.`);
    for (const r of helius.reports()) {
      console.log(`Onchain ${r.source} for ${r.issuerId}: ${r.records} (complete: ${r.complete}), ${r.withSupply} with supply, ${r.withoutMetadata} without metadata, ${r.withoutAffix} not named as the issuer's products${r.error ? `, FAILED: ${r.error}` : ""}`);
    }
    console.log(`Creator proof not established for ${result.unproven.length}:`);
    for (const u of result.unproven) console.log(`  ${u.issuerId.padEnd(28)} ${u.symbol.padEnd(12)} ${u.reason}  ${u.mint}`);
    const stats = helius.stats();
    console.log(`Helius calls: ${stats.calls} (retries ${stats.retries}, failures ${stats.failures})`, stats.byMethod);
  } else {
    console.log("HELIUS_API_KEY not set: onchain enumeration and creator proof skipped.");
  }
  console.log(`Registry: ${assets.length} assets, ${assets.flatMap((a) => a.tokens).length} tokens. CoinGecko calls: ${coingecko.callCount}`);
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : "Supplement failed");
  process.exit(1);
});
