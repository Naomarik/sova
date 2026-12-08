/** A bounded memo whose entries hold only under the exact stamp they were kept with (a file or folder's identity
    and times): a changed stamp is a miss. The most recently kept or used entry is last; past `cap` the oldest goes. */
export class StampMemo<V> {
  readonly #entries = new Map<string, { stamp: string; value: V }>();
  constructor(readonly cap: number) {}
  /** The value kept for `key` under exactly `stamp`, if any. */
  get(key: string, stamp: string): { value: V } | undefined {
    const kept = this.#entries.get(key);
    if (!kept || kept.stamp !== stamp) return undefined;
    this.#entries.delete(key); this.#entries.set(key, kept);
    return { value: kept.value };
  }
  /** Keeps `value` for `key` under `stamp` when `keep`; otherwise forgets whatever `key` held. */
  set(key: string, stamp: string, value: V, keep = true): void {
    this.#entries.delete(key);
    if (!keep) return;
    this.#entries.set(key, { stamp, value });
    if (this.#entries.size > this.cap) this.#entries.delete(this.#entries.keys().next().value!);
  }
}
