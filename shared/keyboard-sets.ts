/**
 * Settings → Keyboard's **keyboard sets**: named sets of key overrides, one of them active, Sova-wide (not tied to a
 * chat profile) and kept by the server so every device shows the same keys. GET and PUT `/api/settings/keybindings`
 * (server/keybindings.ts) carry the whole document; the page edits it in src/lib/keyboard-sets.ts.
 *
 * An override maps an action id of the key table (src/commands/keys.ts) to a chord, or to null (unbound). An
 * action with no override keeps the table's default. A chord is one step, or two steps split by one space
 * (a sequence, "Alt+G s"); a step is its modifiers in the order Mod, Alt, Shift, then the key: "Alt+N", "Mod+K",
 * "Alt+ArrowDown", "Alt+,", "j", "?". Mod is Ctrl, or ⌘ on a Mac. The key table's own parser
 * (src/lib/key-bindings.ts `parseChord`) is the full rule; this check is only the stored shape.
 *
 * DOM-free and dependency-free: the server and the page both validate with `checkKeyboardSets`.
 */

export interface KeyboardSet {
  /** Stable id, `[a-z0-9-]`, 1–40 characters. */
  id: string;
  /** What the picker shows: one line, 1–40 characters, unique in the document (case aside). */
  name: string;
  /** action id → chord, or null: unbound. */
  overrides: Record<string, string | null>;
}

/** GET `/api/settings/keybindings`'s answer and PUT's body. */
export interface KeyboardSets {
  /** The id of the set in force. */
  active: string;
  sets: KeyboardSet[];
}

export const DEFAULT_SET_ID = "default";
export const SET_NAME_MAX = 40;
export const MAX_SETS = 20;
export const MAX_OVERRIDES = 200;

/** What a server with no saved file answers: one set, "Default", with no overrides. */
export const defaultKeyboardSets = (): KeyboardSets => ({ active: DEFAULT_SET_ID, sets: [{ id: DEFAULT_SET_ID, name: "Default", overrides: {} }] });

const SET_ID = /^[a-z0-9-]{1,40}$/;
const ACTION_ID = /^[a-z][a-z0-9-]*(?:\.[a-z0-9-]+)*$/;
const STEP = /^(?:Mod\+)?(?:Alt\+)?(?:Shift\+)?(?:\+|[^\s+]{1,24})$/u;

/** Whether `chord` is a chord string this format allows (one or two steps). */
export function isChord(chord: unknown): chord is string {
  if (typeof chord !== "string" || chord.length > 80) return false;
  const steps = chord.split(" ");
  return steps.length <= 2 && steps.every((s) => STEP.test(s));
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
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return no("Expected { active, sets: [{ id, name, overrides }] }.");
  const r = raw as Record<string, unknown>;
  if (!Array.isArray(r.sets) || r.sets.length === 0) return no("There must be at least 1 keyboard set.");
  if (r.sets.length > MAX_SETS) return no(`There can be at most ${MAX_SETS} keyboard sets.`);
  const sets: KeyboardSet[] = [];
  const ids = new Set<string>();
  const names = new Set<string>();
  for (const s of r.sets as unknown[]) {
    if (!s || typeof s !== "object" || Array.isArray(s)) return no("Each keyboard set must be { id, name, overrides }.");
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
    ids.add(o.id);
    names.add(name.toLowerCase());
    sets.push({ id: o.id, name, overrides });
  }
  if (typeof r.active !== "string" || !ids.has(r.active)) return no("The active keyboard set must be one of the sets.");
  return { ok: true, value: { active: r.active, sets } };
}
