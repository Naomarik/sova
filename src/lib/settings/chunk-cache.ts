/**
 * The Settings frame's later chunks (each screen's panel, the find box's index): each loads once and is shared by every
 * ask made while it loads; a load that fails is forgotten, so the next ask (a Try Again, a later hover) imports it
 * afresh instead of handing back the old failure. A preload asks the same way and says nothing when it fails: the
 * screen's own ask says it. Pure: no DOM, no Solid.
 */
export interface ChunkCache<K extends string, V> {
  /** The key's chunk: the one already loading or loaded, else a fresh import. */
  load(key: K): Promise<V>;
  /** Starts the key's load, if none is under way, and never fails. */
  preload(key: K): void;
}

export function chunkCache<K extends string, V>(loaders: Readonly<Record<K, () => Promise<V>>>): ChunkCache<K, V> {
  const loads = new Map<K, Promise<V>>();
  const load = (key: K): Promise<V> => {
    const held = loads.get(key);
    if (held) return held;
    // A loader that throws before it returns a promise fails the same way as one whose promise rejects.
    const p = new Promise<V>((resolve) => resolve(loaders[key]()));
    loads.set(key, p);
    p.catch(() => {
      if (loads.get(key) === p) loads.delete(key);
    });
    return p;
  };
  return { load, preload: (key) => void load(key).catch(() => undefined) };
}
