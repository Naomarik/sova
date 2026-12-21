/**
 * Settings → Keyboard's **keyboard sets**: named sets of keys, Sova-wide (not tied to a chat profile) and kept
 * by the server so every device shows the same sets. Which set is in force is each browser's own pick, kept in that
 * browser (src/lib/keyboard-sets.ts), never in this document. GET and PUT `/api/settings/keybindings`
 * (server/keybindings.ts) carry the whole document with the revision it was saved at; the page edits it in
 * src/lib/keyboard-sets.ts.
 *
 * A set holds two records, both keyed by an action id of the key table (src/commands/keys.ts): `overrides`, the keys the
 * person chose, each a chord or null (unbound); and `defaults`, the default each action had when the set first held it
 * (a DefaultChord, shared/key-defaults.ts: it may differ by system). An action's key in the set is its override, else
 * its frozen default, so a later Sova with other defaults moves no key. The server freezes them (server/keyboard-fill.ts),
 * on every read and before every save, so a set it answers has an entry for every action it knows; only the default
 * document of a damaged or newer file has none. An id Sova no longer knows may stay in either record; it means nothing.
 * A chord is one step, or two steps split by one space
 * (a sequence, "Alt+G s"); a step is its modifiers in the order Mod, Alt, Shift, then the key: "Alt+N", "Mod+K",
 * "Alt+ArrowDown", "Alt+,", "j", "?". Mod is Ctrl, or ⌘ on a Mac. The key table's own parser
 * (src/lib/key-bindings.ts `parseChord`) is the full rule; this check is only the stored shape.
 *
 * DOM-free and dependency-free: the server and the page both validate with `checkKeyboardSets`.
 */

import type { DefaultChord } from "./key-defaults";

export interface KeyboardSet {
  /** Stable id, `[a-z0-9-]`, 1–40 characters. */
  id: string;
  /** What the picker shows: one line, 1–40 characters, unique in the document (case aside). */
  name: string;
  /** action id → the default the action had when this set first held it, on each system; {} when none was saved. */
  defaults: Record<string, DefaultChord>;
  /** The keys the person chose: action id → chord, or null: unbound. */
  overrides: Record<string, string | null>;
}

/** The saved document: every set, shared by every device. */
export interface KeyboardSets {
  sets: KeyboardSet[];
}

/** How the saved file read: cleanly (`ok`, also when none is saved), saved by a newer Sova (`newer`: the default
    document, and saves are refused until this Sova is updated), or damaged and kept aside (`damaged`: the default
    document; said once, by the read that found it). */
export type KeyboardSetsState = "ok" | "newer" | "damaged";

/** GET `/api/settings/keybindings`'s answer, and PUT's when it saved. `revision` goes up by 1 on each save, never when
    the server only froze defaults (a page that read before can still save); 0 before the first save. */
export interface KeyboardSetsAnswer {
  state: KeyboardSetsState;
  revision: number;
  document: KeyboardSets;
}

/** PUT's body: the whole document, and the revision the page last read, so a save made from out-of-date keys is
    refused rather than written over newer ones. */
export interface KeyboardSetsSave {
  revision: number;
  document: KeyboardSets;
}

/** PUT's 409: `stale`, the revision is not the saved one (another window or device saved since), with the saved
    document and its revision; `newer`, the file was saved by a newer Sova, with the default document. */
export interface KeyboardSetsRefusal {
  code: "stale" | "newer";
  error: string;
  revision: number;
  document: KeyboardSets;
}

/** The largest PUT body the server reads: above the largest document the check accepts (20 sets of 200 chosen keys and
    200 defaults, about 2.7 MB in three-byte characters). */
export const KEYBOARD_SETS_MAX_BYTES = 4 * 1024 * 1024;

export const DEFAULT_SET_ID = "default";
export const SET_NAME_MAX = 40;
export const MAX_SETS = 20;
export const MAX_OVERRIDES = 200;
export const MAX_DEFAULTS = 200;

/** The starter document: one set, "Default", with no key chosen and no default frozen yet. */
export const defaultKeyboardSets = (): KeyboardSets => ({ sets: [{ id: DEFAULT_SET_ID, name: "Default", defaults: {}, overrides: {} }] });

/** A browser's pick of the set in force, `{id, name}` (the name, to say which set went if another device deletes it). */
export interface KeyboardSetPick {
  id: string;
  name: string;
}
/** A browser's stored pick (src/lib/keyboard-sets.ts), or null: none, or junk (the first set is then in force). */
export function parseKeyboardPick(raw: string | null): KeyboardSetPick | null {
  try {
    const p = raw ? (JSON.parse(raw) as Partial<KeyboardSetPick> | null) : null;
    return p && typeof p.id === "string" && typeof p.name === "string" ? { id: p.id, name: p.name } : null;
  } catch {
    return null;
  }
}

const SET_ID = /^[a-z0-9-]{1,40}$/;
const ACTION_ID = /^[a-z][a-z0-9-]*(?:\.[a-z0-9-]+)*$/;
/** A step's key: "+", or 1–24 characters with no space, no "+", and nothing invisible (control, format, private-use or
    unassigned characters: \p{C}). */
const STEP = /^(?:Mod\+)?(?:Alt\+)?(?:Shift\+)?(?:\+|[^\s+\p{C}]{1,24})$/u;

/** Whether `chord` is a chord string this format allows (one or two steps). */
export function isChord(chord: unknown): chord is string {
  if (typeof chord !== "string" || chord.length > 80) return false;
  const steps = chord.split(" ");
  return steps.length <= 2 && steps.every((s) => STEP.test(s));
}

/** A frozen default: a chord, null, or one of either for each system. */
function frozenDefault(raw: unknown): { value: DefaultChord } | null {
  if (raw === null || isChord(raw)) return { value: raw };
  if (!raw || typeof raw !== "object") return null;
  const { mac, other } = raw as Record<string, unknown>;
  return (mac === null || isChord(mac)) && (other === null || isChord(other)) ? { value: { mac, other } } : null;
}

/** The name as it is kept, or null when it isn't one: one line, trimmed, 1–40 characters, no control characters. */
export function cleanSetName(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const t = raw.replace(/\s+/g, " ").trim();
  if (!t || t.length > SET_NAME_MAX || /[\u0000-\u001f\u007f]/.test(t)) return null;
  return t;
}

export type KeyboardSetsCheck = { ok: true; value: KeyboardSets } | { ok: false; why: string };

/** The whole document checked, every refusal one sentence a page can show. Names come back trimmed. */
export function checkKeyboardSets(raw: unknown): KeyboardSetsCheck {
  const no = (why: string): KeyboardSetsCheck => ({ ok: false, why });
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return no("Expected { sets: [{ id, name, defaults, overrides }] }.");
  const r = raw as Record<string, unknown>;
  if (!Array.isArray(r.sets) || r.sets.length === 0) return no("There must be at least 1 keyboard set.");
  if (r.sets.length > MAX_SETS) return no(`There can be at most ${MAX_SETS} keyboard sets.`);
  const sets: KeyboardSet[] = [];
  const ids = new Set<string>();
  const names = new Set<string>();
  for (const s of r.sets as unknown[]) {
    if (!s || typeof s !== "object" || Array.isArray(s)) return no("Each keyboard set must be { id, name, defaults, overrides }.");
    const o = s as Record<string, unknown>;
    if (typeof o.id !== "string" || !SET_ID.test(o.id)) return no("A keyboard set's id must be 1–40 lowercase letters, digits or dashes.");
    if (ids.has(o.id)) return no(`2 keyboard sets have the id "${o.id}".`);
    const name = cleanSetName(o.name);
    if (name === null) return no(`A keyboard set's name must be 1–${SET_NAME_MAX} characters on one line.`);
    if (names.has(name.toLowerCase())) return no(`There's already a keyboard set called "${name}".`);
    const ov = o.overrides ?? {};
    if (!ov || typeof ov !== "object" || Array.isArray(ov)) return no(`"${name}": overrides must be an object of action id → key or null.`);
    const entries = Object.entries(ov as Record<string, unknown>);
    if (entries.length > MAX_OVERRIDES) return no(`"${name}": at most ${MAX_OVERRIDES} changed keys.`);
    const overrides: Record<string, string | null> = {};
    for (const [action, chord] of entries) {
      if (action.length > 64 || !ACTION_ID.test(action)) return no(`"${name}": "${action.slice(0, 64)}" isn't an action id.`);
      if (chord !== null && !isChord(chord)) return no(`"${name}": the key for ${action} isn't a key this page can record.`);
      overrides[action] = chord;
    }
    const fr = o.defaults ?? {}; // a set saved before defaults were frozen has none
    if (!fr || typeof fr !== "object" || Array.isArray(fr)) return no(`"${name}": defaults must be an object of action id → default key.`);
    const frozen = Object.entries(fr as Record<string, unknown>);
    if (frozen.length > MAX_DEFAULTS) return no(`"${name}": at most ${MAX_DEFAULTS} default keys.`);
    const defaults: Record<string, DefaultChord> = {};
    for (const [action, raw] of frozen) {
      if (action.length > 64 || !ACTION_ID.test(action)) return no(`"${name}": "${action.slice(0, 64)}" isn't an action id.`);
      const d = frozenDefault(raw);
      if (!d) return no(`"${name}": the default key for ${action} isn't a key this page can record.`);
      defaults[action] = d.value;
    }
    ids.add(o.id);
    names.add(name.toLowerCase());
    sets.push({ id: o.id, name, defaults, overrides });
  }
  return { ok: true, value: { sets } };
}
