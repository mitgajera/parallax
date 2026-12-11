import overrides from "@/data/reference-overrides.json";

const LISTED = new Map(
  Object.entries(overrides as Record<string, { listedAs?: string }>).flatMap(([rwaId, entry]) => (entry.listedAs ? [[rwaId, entry.listedAs] as const] : [])),
);

export function listedAsOf(rwaId: string): string | null {
  return LISTED.get(rwaId) ?? null;
}
