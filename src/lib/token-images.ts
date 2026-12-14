import companyLogos from "@/data/company-logos.json";
import registry from "@/data/registry.json";
import images from "@/data/token-images.json";

const byCoin = images as Record<string, string>;
const byCompany = companyLogos as Record<string, string>;
const byMint = new Map<string, string>();
const byAsset = new Map<string, string>();

for (const asset of registry as { rwaId: string; tokens: { coinId: string; mint: string }[] }[]) {
  for (const token of asset.tokens) {
    const image = byCoin[token.coinId];
    if (!image) continue;
    byMint.set(token.mint, image);
    if (!byAsset.has(asset.rwaId)) byAsset.set(asset.rwaId, image);
  }
  // A company with no token image falls back to its official logo from the Finnhub profile.
  const logo = byCompany[asset.rwaId];
  if (!logo || byAsset.has(asset.rwaId)) continue;
  byAsset.set(asset.rwaId, logo);
  for (const token of asset.tokens) if (!byMint.has(token.mint)) byMint.set(token.mint, logo);
}

export function imageForMint(mint: string): string | null {
  return byMint.get(mint) ?? null;
}

export function imageForAsset(rwaId: string): string | null {
  return byAsset.get(rwaId) ?? null;
}
