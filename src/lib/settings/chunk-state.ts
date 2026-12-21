import { createSignal, type Accessor } from "solid-js";

/** Where a chunk a screen waits for stands: loading (the screen shows its heading and a loading line), ready, or
    failed (the screen says so and offers Try Again). */
export type ChunkState<V> = { readonly kind: "loading" } | { readonly kind: "ready"; readonly value: V } | { readonly kind: "failed" };

/**
 * A chunk's standing for one screen: it starts loading at once; `retry` asks again (with a chunkCache, a failed
 * import is forgotten, so this imports afresh). Only the newest ask's answer counts, so a slow failure can't
 * overwrite a later success. No DOM.
 */
export function chunkState<V>(load: () => Promise<V>): { state: Accessor<ChunkState<V>>; retry(): void } {
  const [state, setState] = createSignal<ChunkState<V>>({ kind: "loading" });
  let asked = 0;
  const ask = () => {
    const mine = ++asked;
    setState({ kind: "loading" });
    load().then(
      (value) => mine === asked && setState({ kind: "ready", value }),
      () => mine === asked && setState({ kind: "failed" }),
    );
  };
  ask();
  return { state, retry: ask };
}
