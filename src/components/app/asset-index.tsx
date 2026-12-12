"use client";

import { createContext, type ReactNode, useContext } from "react";
import type { PaletteAsset } from "@/lib/palette/search";

export interface AssetRef {
  rwaId: string;
  ticker: string;
  name: string;
  mint: string | null;
  symbol: string | null;
}

export interface AssetLookup {
  byId: Map<string, AssetRef>;
  byMint: Map<string, AssetRef>;
}

const EMPTY: AssetLookup = { byId: new Map(), byMint: new Map() };
const IndexContext = createContext<AssetLookup>(EMPTY);
const cache = new WeakMap<PaletteAsset[], AssetLookup>();

function build(index: PaletteAsset[]): AssetLookup {
  const hit = cache.get(index);
  if (hit) return hit;
  const lookup: AssetLookup = { byId: new Map(), byMint: new Map() };
  for (const [rwaId, ticker, name, tokens] of index) {
    lookup.byId.set(rwaId, { rwaId, ticker, name, mint: tokens[0]?.[0] ?? null, symbol: tokens[0]?.[1] ?? null });
    for (const [mint, symbol] of tokens) lookup.byMint.set(mint, { rwaId, ticker, name, mint, symbol });
  }
  cache.set(index, lookup);
  return lookup;
}

export function AssetIndexProvider({ index, children }: { index: PaletteAsset[]; children: ReactNode }) {
  return <IndexContext value={build(index)}>{children}</IndexContext>;
}

export function useAssetLookup(): AssetLookup {
  return useContext(IndexContext);
}
