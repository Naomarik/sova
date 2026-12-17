import { FIREWORKS_NAME, FIREWORKS_PROVIDER, fireworksModelName, namedModel } from "../../shared/fireworks";

/**
 * How a list names models that have a readable name (§app.fireworks-provider/names). The names themselves are
 * shared/fireworks.ts's; this holds only what a list adds: which provider, and telling two like names apart.
 */

/** A name's possessive: "zai's", "Fireworks'". */
export const ofName = (name: string): string => `${name}${name.endsWith("s") ? "'" : "'s"}`;

/** A line that holds model refs among other words ("pi · fireworks/… · high"), as a person reads it. */
export const namedIn = (text: string): string => text.replace(/(?:\bfireworks\/)?\baccounts\/[^/\s]+\/(?:models|routers)\/[\w-]+/g, namedModel);

/** What a list knows of a model: its ref, and the server's name for it when it sent one. */
export type Listed = string | { ref: string; name?: string };
const refOf = (m: Listed): string => (typeof m === "string" ? m : m.ref);
/** A Fireworks model's name in a list: the rule's, else the name the user gave one of their own in models.json. */
const ownName = (m: Listed): string | null => {
  const ref = refOf(m);
  return ref.startsWith(`${FIREWORKS_PROVIDER}/`) ? (fireworksModelName(ref) ?? (typeof m === "string" ? undefined : m.name) ?? null) : null;
};

/** One provider's models in list order: by id, and Fireworks' by the name they are shown by. */
export const inListOrder = (a: { ref: string; id: string; name?: string }, b: { ref: string; id: string; name?: string }): number =>
  (ownName(a) ?? a.id).localeCompare(ownName(b) ?? b.id) || a.id.localeCompare(b.id);

/** Every search word is in the model's ref or its name. */
export const matchesWords = (m: { ref: string; name?: string }, words: readonly string[]): boolean =>
  words.every((w) => m.ref.toLowerCase().includes(w) || !!m.name?.toLowerCase().includes(w));

/**
 * Names one list's Fireworks models by ref, null for every other provider's. Where two share a name (models/x beside
 * routers/x) each also shows the end of its id, as long as it takes to differ from the others'.
 */
export function listNames(models: readonly Listed[]): (ref: string) => string | null {
  const names = new Map<string, string>();
  for (const m of models) {
    const name = ownName(m);
    if (name && !names.has(refOf(m))) names.set(refOf(m), name);
  }
  const alike = new Map<string, string[]>();
  for (const [ref, name] of names) alike.set(name, [...(alike.get(name) ?? []), ref]);
  for (const [name, refs] of alike) {
    if (refs.length < 2) continue;
    const parts = refs.map((ref) => ref.split("/"));
    const tail = (p: string[], n: number) => p.slice(-n).join("/");
    const most = Math.max(...parts.map((p) => p.length));
    let n = 1;
    while (n < most && new Set(parts.map((p) => tail(p, n))).size < refs.length) n++;
    refs.forEach((ref, i) => names.set(ref, `${name} · ${tail(parts[i]!, n)}`));
  }
  return (ref) => names.get(ref) ?? fireworksModelName(ref);
}

/**
 * A select's labels, where every provider's models share one list: "GLM 5.3 Flash (US) · Fireworks", and the ref
 * itself for every other provider, as before. The ref stays the option's `title`.
 */
export function refLabels(models: readonly Listed[]): (ref: string) => string {
  const names = listNames(models);
  return (ref) => {
    const name = names(ref);
    return name ? `${name} · ${FIREWORKS_NAME}` : ref;
  };
}
/** One such label on its own. */
export const refLabel = (ref: string): string => refLabels([ref])(ref);
