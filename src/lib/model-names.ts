import type { ModelInfo } from "../../shared/protocol";
import { FIREWORKS_NAME, FIREWORKS_PROVIDER, fireworksModelName } from "../../shared/fireworks";

/**
 * How a list names models that have a readable name (§app.fireworks-provider/names). The names themselves are
 * shared/fireworks.ts's; this holds only what a list adds: which provider, and telling two like names apart.
 */

/** A provider as a list heads it: Fireworks by its name, every other by its id. */
export const providerWord = (provider: string): string => (provider === FIREWORKS_PROVIDER ? FIREWORKS_NAME : provider);

/** A model as a sentence names it: a Fireworks model by its name, every other by the ref or id given. */
export const nameOr = (ref: string): string => fireworksModelName(ref) ?? ref;

/** One provider's models in list order: by id, and Fireworks' by the name they are shown by. */
export const inListOrder = (a: { ref: string; id: string }, b: { ref: string; id: string }): number =>
  (fireworksModelName(a.ref) ?? a.id).localeCompare(fireworksModelName(b.ref) ?? b.id) || a.id.localeCompare(b.id);

/** Every search word is in the model's ref or its name. */
export const matchesWords = (m: { ref: string; name?: string }, words: readonly string[]): boolean =>
  words.every((w) => m.ref.toLowerCase().includes(w) || !!m.name?.toLowerCase().includes(w));

/**
 * For Fireworks models in one list that share a name (models/x beside routers/x): the end of each one's id, as
 * long as it takes to differ from the others'. A model whose name is its own has no entry.
 */
export function likeNames(refs: readonly string[]): Map<string, string> {
  const byName = new Map<string, string[]>();
  for (const ref of new Set(refs)) {
    const name = fireworksModelName(ref);
    if (name) byName.set(name, [...(byName.get(name) ?? []), ref]);
  }
  const out = new Map<string, string>();
  for (const same of byName.values()) {
    if (same.length < 2) continue;
    const parts = same.map((ref) => ref.split("/"));
    const tail = (p: string[], n: number) => p.slice(-n).join("/");
    const most = Math.max(...parts.map((p) => p.length));
    let n = 1;
    while (n < most && new Set(parts.map((p) => tail(p, n))).size < same.length) n++;
    same.forEach((ref, i) => out.set(ref, tail(parts[i]!, n)));
  }
  return out;
}

/** A model's label in a list of `refs`: a Fireworks model's name, with its id's end when another shares it; else null. */
export function listName(ref: string, like: ReadonlyMap<string, string>): string | null {
  const name = fireworksModelName(ref);
  const end = like.get(ref);
  return name && end ? `${name} · ${end}` : name;
}

/**
 * A select's label for a ref, where every provider's models share one list: "GLM 5.3 Flash (US) · Fireworks", and
 * the ref itself for every other provider, as before. The ref stays the option's `title`.
 */
export function refLabel(ref: string, like: ReadonlyMap<string, string> = new Map()): string {
  const name = listName(ref, like);
  return name ? `${name} · ${FIREWORKS_NAME}` : ref;
}

/** `refLabel` over one list, its like names told apart. */
export function refLabels(models: readonly (string | Pick<ModelInfo, "ref">)[]): (ref: string) => string {
  const like = likeNames(models.map((m) => (typeof m === "string" ? m : m.ref)));
  return (ref) => refLabel(ref, like);
}
