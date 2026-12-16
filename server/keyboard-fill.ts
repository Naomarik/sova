// Freezing Sova's default keys into keyboard sets (shared/keyboard-sets.ts `defaults`), so a release that changes a
// default moves nobody's keys. Pure: server/keybindings.ts runs it on every read and before every save.
//
// `fillDefaults` adds each action a set holds no frozen default for, and changes nothing else:
// - A set with none at all takes the release's defaults as they are, a key the person chose on one of them included:
//   the two rows share that key already, and nothing on screen may change.
// - A set with some: the action is new to it. On each system it takes its default when no action there uses that key,
//   else no key, so a new action never takes a key someone presses.
// - A save (`saved`: the document it replaces) that lacks an entry the saved set has takes the saved one, never the
//   release's: the page that sent it was opened before the set was filled. A half that would clash with a key the save
//   puts in force is null instead, unless the same two actions shared those keys in the saved set already.
//
// A key in force is the action's override, else its frozen default on that system: a default under an override is no key
// in force, so it neither blocks another action nor is blocked.
import { KEY_DEFAULTS, type DefaultChord } from "../shared/key-defaults";
import { MAX_DEFAULTS, type KeyboardSet, type KeyboardSets } from "../shared/keyboard-sets";
import { chordForSystem, chordsClash } from "../src/lib/key-bindings";

/** A release as keys go: its actions, and the default each has. */
export interface KeyRelease {
  ids: readonly string[];
  defaults: Readonly<Record<string, DefaultChord>>;
}

/** The running Sova's. */
export const THIS_RELEASE: KeyRelease = { ids: Object.keys(KEY_DEFAULTS), defaults: KEY_DEFAULTS };

const SYSTEMS = [true, false] as const; // a Mac, every other system

/** `document` with every set's missing defaults frozen: the same object when none was missing. */
export function fillDefaults(document: KeyboardSets, release: KeyRelease = THIS_RELEASE, saved?: KeyboardSets): KeyboardSets {
  const sets = document.sets.map((s) => fillSet(s, release, saved?.sets.find((x) => x.id === s.id)));
  return sets.some((s, i) => s !== document.sets[i]) ? { ...document, sets } : document;
}

function fillSet(set: KeyboardSet, release: KeyRelease, saved: KeyboardSet | undefined): KeyboardSet {
  const missing = release.ids.filter((id) => !Object.hasOwn(set.defaults, id));
  if (missing.length === 0) return set;
  const defaults: Record<string, DefaultChord> = { ...set.defaults };
  const inForce = (s: KeyboardSet, id: string, mac: boolean): string | null =>
    Object.hasOwn(s.overrides, id) ? s.overrides[id]! : Object.hasOwn(s.defaults, id) ? chordForSystem(s.defaults[id]!, mac) : null;
  const filled: KeyboardSet = { ...set, defaults };

  /** Freeze `d` for `id`; with a key it would put in force on a system where another action's clashes, null there. */
  const freeze = (id: string, d: DefaultChord, stood: (other: string, mac: boolean) => boolean) => {
    const half = (mac: boolean): string | null => {
      const chord = chordForSystem(d, mac);
      const taken = release.ids.some((o) => o !== id && chordsClash(chord, inForce(filled, o, mac)) && !stood(o, mac));
      return taken ? null : chord;
    };
    const [mac, other] = Object.hasOwn(set.overrides, id) ? SYSTEMS.map((m) => chordForSystem(d, m)) : SYSTEMS.map(half);
    defaults[id] = mac === other ? mac! : { mac: mac!, other: other! };
  };

  // What the saved set froze. Actions whose frozen default was their key go first, so one whose override this save drops
  // gives way to them.
  const kept = saved ? missing.filter((id) => Object.hasOwn(saved.defaults, id)) : [];
  const chosen = (id: string) => Object.hasOwn(saved!.overrides, id);
  for (const id of [...kept.filter((id) => !chosen(id)), ...kept.filter(chosen)])
    freeze(id, saved!.defaults[id]!, (o, mac) => !chosen(id) && inForce(saved!, o, mac) === inForce(filled, o, mac));

  // What no set has frozen: the release's.
  const first = Object.keys(defaults).length === 0;
  for (const id of missing)
    if (!Object.hasOwn(defaults, id)) {
      if (first) defaults[id] = release.defaults[id] ?? null;
      else freeze(id, release.defaults[id] ?? null, () => false);
    }

  // Never more than the document's own check takes, or the next read would call the file damaged: past that, entries of
  // actions this release doesn't have go, the oldest first.
  const unknown = Object.keys(defaults).filter((id) => !release.ids.includes(id));
  for (const id of unknown.slice(0, Math.max(0, Object.keys(defaults).length - MAX_DEFAULTS))) delete defaults[id];
  return filled;
}
