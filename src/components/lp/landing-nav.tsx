import registry from "@/data/registry.json";
import type { Asset } from "@/lib/domain/types";
import { paletteIndex } from "@/lib/palette/search";
import { HeroNav } from "./hero-nav";
import "./hero.css";

const PALETTE_INDEX = paletteIndex(registry as Asset[]);

export function LandingNav() {
  return <HeroNav index={PALETTE_INDEX} />;
}
