export interface TtlCache<T> {
  get(key: string, load: () => Promise<T>): Promise<T>;
}

export function createTtlCache<T>(ttlMs: number, maxEntries = 200, now: () => number = Date.now, keep?: (value: T) => boolean): TtlCache<T> {
  const entries = new Map<string, { at: number; value: Promise<T> }>();
  return {
    get(key, load) {
      const at = now();
      const hit = entries.get(key);
      if (hit && at - hit.at < ttlMs && at >= hit.at) return hit.value;
      entries.delete(key);
      if (entries.size >= maxEntries) entries.delete(entries.keys().next().value!);
      const entry = { at, value: load() };
      entries.set(key, entry);
      entry.value.then(
        (value) => {
          if (keep && !keep(value) && entries.get(key) === entry) entries.delete(key);
        },
        () => {
          if (entries.get(key) === entry) entries.delete(key);
        },
      );
      return entry.value;
    },
  };
}
