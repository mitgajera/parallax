import registry from "@/data/registry.json";
import type { Asset } from "@/lib/domain/types";

const assets = registry as Asset[];

export const REGISTRY_COMPANIES = assets.length;
export const REGISTRY_TOKENS = assets.reduce((sum, asset) => sum + asset.tokens.length, 0);
export const REGISTRY_ISSUER_NAMES = [...new Set(assets.flatMap((asset) => asset.tokens.map((token) => token.issuerName)))];
export const REGISTRY_ISSUERS = REGISTRY_ISSUER_NAMES.length;
