import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import registry from "@/data/registry.json";
import type { Asset } from "@/lib/domain/types";
import { serverEnv } from "@/lib/env";
import { isUsEquitySymbol } from "@/lib/recorder/plan";
import { createFinnhubClient } from "@/lib/sources/finnhub/client";
import { matchCompanyName } from "@/lib/sources/finnhub/name-match";
import { createRateLimiter } from "@/lib/sources/rate-limit";

const CALL_INTERVAL_MS = 2500;
const outputPath = resolve(dirname(fileURLToPath(import.meta.url)), "../src/data/reference-checks.json");

type Status = "match" | "mismatch" | "no_profile" | "error";

interface Check {
  name: string;
  symbol: string;
  assetClass: string;
  finnhubName: string | null;
  status: Status;
}

const finnhub = createFinnhubClient({ apiKey: serverEnv().FINNHUB_API_KEY, rateLimiter: createRateLimiter(CALL_INTERVAL_MS) });

async function main() {
  const assets = (registry as Asset[]).filter((asset) => asset.assetClass !== "commodity" && isUsEquitySymbol(asset.referenceSymbol));
  const fresh = process.argv.includes("--fresh");
  const previous: Record<string, Check> = !fresh && existsSync(outputPath) ? JSON.parse(readFileSync(outputPath, "utf8")) : {};
  const checks: Record<string, Check> = {};
  let done = 0;
  for (const asset of assets) {
    const symbol = asset.referenceSymbol!;
    const known = previous[asset.rwaId];
    if (known && known.symbol === symbol && known.name === asset.name && known.assetClass === asset.assetClass && known.status !== "error") {
      checks[asset.rwaId] = known;
      continue;
    }
    let check: Check;
    try {
      const profile = await finnhub.getProfile(symbol);
      check = profile
        ? { name: asset.name, symbol, assetClass: asset.assetClass, finnhubName: profile.name, status: matchCompanyName(asset.name, profile.name) }
        : { name: asset.name, symbol, assetClass: asset.assetClass, finnhubName: null, status: "no_profile" };
    } catch {
      check = { name: asset.name, symbol, assetClass: asset.assetClass, finnhubName: null, status: "error" };
    }
    checks[asset.rwaId] = check;
    if (++done % 50 === 0) {
      writeFileSync(outputPath, `${JSON.stringify(checks, null, 2)}\n`);
      console.log(`${done}/${assets.length}`);
    }
  }
  writeFileSync(outputPath, `${JSON.stringify(checks, null, 2)}\n`);
  const counts: Record<string, number> = {};
  for (const check of Object.values(checks)) counts[check.status] = (counts[check.status] ?? 0) + 1;
  console.log("done", counts);
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : "Reference check failed");
  process.exit(1);
});
