// Settings → Keyboard's keyboard sets on the page: the server's document (GET/PUT /api/settings/keybindings,
// shared/keyboard-sets.ts), the edits Settings → Keyboard and the palette make to it, and the active set's overrides
// pushed into the key table (commands/keys `setOverrides`) on load, on every change, and when the window comes back
// (another tab or device may have changed them; nothing pushes settings to an open page).
//
// The edits are pure functions of the document (unit-tested in keyboard-sets.test.ts); `saveKeyboardSets` shows a
// change at once and puts the server's answer back, or the document before it when the save fails.
//
// For the palette: `keyboardSets()` (reactive; null until loaded) lists the sets, `activeSet(doc)` is the one in force,
// `chooseKeyboardSet(id)` makes another active and saves it, and `editKey(id)` opens Settings → Keyboard recording
// that row's key ("Change key…").

import { createSignal } from "solid-js";
import { cleanSetName, MAX_SETS, type KeyboardSet, type KeyboardSets } from "../../shared/keyboard-sets";
import { defaultChordOf, KEYS, setOverrides, type KeyGroup, type KeyId, type KeyRow } from "../commands/keys";
import { getKeyboardSets, putKeyboardSets } from "./api";
import { onPageBack } from "./page-back";
import { openSettings } from "./settings-nav";
import { announce } from "./ui-state";
import { browserUses, chordsClash, findConflicts, firesInTextEntry, formatChord, movesCaret, normalizeChord, optionTypesInField, parseChord, unavailableReason, type KeySystem } from "./key-bindings";
import { keyPlatform } from "./type-anywhere";

export type { KeyboardSet, KeyboardSets };

// ---- reading a set ----

/** The rows Settings → Keyboard lists: every row the person may rebind, in the table's order. */
export const REBINDABLE: readonly KeyRow[] = KEYS.filter((r) => r.rebindable);
export const GROUPS: readonly KeyGroup[] = ["Navigation", "Pages", "Chat", "Session details", "Settings"];

/** The set in force (the first one, should `active` ever name none). */
export const activeSet = (doc: KeyboardSets): KeyboardSet => doc.sets.find((s) => s.id === doc.active) ?? doc.sets[0]!;

/** A rebindable row by its id. */
export const rowOf = (id: string): KeyRow | undefined => REBINDABLE.find((r) => r.id === id);

// Every reading below takes `mac` (default: this browser's system): a few rows' defaults go by the system
// (commands/keys defaultChordOf), and the set's overrides hold on every system.

/** A row's chord in a set: its override (null: unbound), else its default on this system. */
export function chordIn(set: KeyboardSet, row: KeyRow, mac: boolean = keyPlatform.mac): string | null {
  return Object.prototype.hasOwnProperty.call(set.overrides, row.id) ? (set.overrides[row.id] ?? null) : defaultChordOf(row, mac);
}

/** Whether the set changes this row's key from its default on this system. */
export const changedIn = (set: KeyboardSet, row: KeyRow, mac: boolean = keyPlatform.mac): boolean => chordIn(set, row, mac) !== defaultChordOf(row, mac);

/** How many rows the set changes. */
export const changedCount = (set: KeyboardSet, mac: boolean = keyPlatform.mac): number => REBINDABLE.filter((r) => changedIn(set, r, mac)).length;

export interface ShownRow {
  row: KeyRow;
  chord: string | null;
  changed: boolean;
}

/** The rows grouped, filtered by `query`: every word must be in the action's name, what it does, its group or its key. */
export function shownGroups(set: KeyboardSet, query: string, mac: boolean): { group: KeyGroup; rows: ShownRow[] }[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const rows = REBINDABLE.map((row) => ({ row, chord: chordIn(set, row, mac), changed: changedIn(set, row, mac) })).filter(({ row, chord }) => {
    const hay = `${row.label} ${row.does} ${row.group} ${formatChord(chord, mac)} ${chord ?? ""}`.toLowerCase();
    return words.every((w) => hay.includes(w));
  });
  return GROUPS.map((group) => ({ group, rows: rows.filter((r) => r.row.group === group) })).filter((g) => g.rows.length > 0);
}

/** The other rows a chord would clash with in this set: the same key, or one starts the other. */
export function clashesIn(set: KeyboardSet, id: KeyId, chord: string, mac: boolean = keyPlatform.mac): KeyRow[] {
  return REBINDABLE.filter((r) => r.id !== id && chordsClash(chord, chordIn(set, r, mac)));
}

/** The pairs of rows that share a key in this set on a system (`mac`), or where one row's key starts the other's. On a
    system where that holds, only one of the two runs. */
export function clashPairs(set: KeyboardSet, mac: boolean): { a: KeyRow; b: KeyRow }[] {
  return findConflicts(REBINDABLE.map((r) => [r.id, chordIn(set, r, mac)] as const)).map((p) => ({ a: rowOf(p.a)!, b: rowOf(p.b)! }));
}

/** The clashes a set already has on this system, by row: each row and the rows it clashes with. A set made on another
    system can hold one (its key may be this system's default of another row); Settings → Keyboard shows them. */
export function standingClashes(set: KeyboardSet, mac: boolean = keyPlatform.mac): Map<KeyId, KeyRow[]> {
  const out = new Map<KeyId, KeyRow[]>();
  const add = (x: KeyRow, y: KeyRow) => out.set(x.id, [...(out.get(x.id) ?? []), y]);
  for (const { a, b } of clashPairs(set, mac)) add(a, b), add(b, a);
  return out;
}

/** The systems that read `mac`'s defaults, as a sentence names them. */
const systemsOf = (mac: boolean) => (mac ? "a Mac" : "Windows and Linux");

/** "On Windows and Linux, Worktrees and Session details would both be Alt+Shift+D, so one of them would do nothing
    there." or null: the clashes an edit would make on the other system (whose defaults differ), said before it's saved. */
export function elsewhereWarning(before: KeyboardSet, after: KeyboardSet, mac: boolean): string | null {
  const other = !mac;
  const had = new Set(clashPairs(before, other).map(({ a, b }) => `${a.id} ${b.id}`));
  const fresh = clashPairs(after, other).filter(({ a, b }) => !had.has(`${a.id} ${b.id}`));
  if (fresh.length === 0) return null;
  const fmt = (c: string | null) => formatChord(c, other);
  const pairs = fresh.map(({ a, b }) => {
    const ca = chordIn(after, a, other);
    const cb = chordIn(after, b, other);
    return ca === cb ? `${a.label} and ${b.label} would both be ${fmt(ca)}` : `${a.label}'s ${fmt(ca)} and ${b.label}'s ${fmt(cb)} would start one another`;
  });
  return `On ${systemsOf(other)}, ${pairs.join("; ")}, so one of them would do nothing there.`;
}

/** What a recorded key would do to a row, before anything is saved. `warn`: this system's browsers use the key
    themselves (browserUses), the key moves the caret in a text box where the row would fire (caretWarning), or the key
    would make a clash on the other system (elsewhereWarning); said before it's saved, and the person may still save it. */
export type Recording =
  | { kind: "refused"; why: string }
  | { kind: "same" }
  | { kind: "clash"; chord: string; others: KeyRow[]; /** The row's old key goes to the one other row. */ swaps: boolean; warn?: string }
  | { kind: "ok"; chord: string; warn?: string };

/** Plain keys a widget already owns (the field hint's promise: "the arrows in dialogs and lists stay as they are"):
    a whole chord of one of these, with no Ctrl, ⌘ or Alt, would take it from every list and button. Inside a sequence
    ("Alt+G ArrowDown") they are fine: the first key has armed it. The recorder never makes Enter a second key: Enter
    keeps the first one (pendingKey). */
const WIDGET_KEYS: Record<string, string> = {
  Enter: "Enter presses the button in focus; Sova keeps it for that.",
  Space: "Space presses the button in focus; Sova keeps it for that.",
  ArrowUp: "The arrows move in lists and menus; Sova keeps them for that.",
  ArrowDown: "The arrows move in lists and menus; Sova keeps them for that.",
  ArrowLeft: "The arrows move in lists and menus; Sova keeps them for that.",
  ArrowRight: "The arrows move in lists and menus; Sova keeps them for that.",
};

/** Why Sova keeps this chord for its widgets, or null. */
export function widgetKeyReason(chord: string): string | null {
  const steps = parseChord(chord);
  if (!steps || steps.length !== 1) return null;
  const st = steps[0]!;
  return st.mod || st.alt ? null : (WIDGET_KEYS[st.key] ?? null);
}

/** "Alt+D moves to the address bar in browsers on Windows and Linux: Sova takes it whenever Session details can act,
    and the browser gets it the rest of the time." or null: the warning before saving a key the browser uses. */
export function browserWarning(chord: string, row: KeyRow | undefined, system: KeySystem): string | null {
  const use = browserUses(chord, system);
  if (!use) return null;
  return `${formatChord(chord, system.mac)} ${use.does} in browsers on ${use.systems}: Sova takes it whenever ${row?.label ?? "this action"} can act, and the browser gets it the rest of the time.`;
}

/** Whether the row would fire in a text box on this chord: the chord holds Ctrl/⌘ or Alt and the row doesn't keep out
    of text boxes (commands/keys firesInField, for a chord not yet saved). */
const firesInFieldOn = (row: KeyRow | undefined, chord: string | null): boolean => !!row && row.textEntry !== "never" && firesInTextEntry(chord);

/** "Alt+↑ moves the caret in text boxes on a Mac; Sova takes it there for Previous session." or null: the warning
    before saving a key that moves the caret (lib/key-bindings movesCaret) on a row that fires in text boxes. */
export function caretWarning(chord: string, row: KeyRow | undefined, system: KeySystem): string | null {
  if (!firesInFieldOn(row, chord)) return null;
  const on = [movesCaret(chord, true) && "a Mac", movesCaret(chord, false) && "Windows and Linux"].filter(Boolean);
  if (on.length === 0) return null;
  return `${formatChord(chord, system.mac)} moves the caret in text boxes on ${on.join(", ")}; Sova takes it there for ${row!.label}.`;
}

/**
 * What Settings → Keyboard adds to a row's line on this system (`mac`), or null: on a Mac, an Option key that types a
 * character fires nothing in a text box ("Not while typing in a text box."); a key that moves the caret on this system,
 * on a row that fires in text boxes, takes that from them ("In a text box it no longer moves the caret.": on a Mac,
 * Next and Previous session's Option+↓/↑ in the message box).
 */
export function rowNote(row: KeyRow, chord: string | null, mac: boolean = keyPlatform.mac): string | null {
  if (!firesInFieldOn(row, chord)) return null;
  if (mac && optionTypesInField(chord)) return "Not while typing in a text box.";
  if (movesCaret(chord, mac)) return "In a text box it no longer moves the caret.";
  return null;
}

export function judgeRecording(set: KeyboardSet, id: KeyId, raw: string, system: KeySystem = keyPlatform): Recording {
  const chord = normalizeChord(raw);
  const why = heldAltReason(raw) ?? unavailableReason(chord ?? raw) ?? (chord ? widgetKeyReason(chord) : null);
  if (!chord || why) return { kind: "refused", why: why ?? "That isn't a key Sova can use." };
  const row = rowOf(id);
  if (row && chordIn(set, row, system.mac) === chord) return { kind: "same" };
  const others = clashesIn(set, id, chord, system.mac);
  const swaps = others.length === 1 && !!row && chordIn(set, row, system.mac) !== null;
  // What saving it would make on the other system, as the way out the person is offered (swap or not) saves it.
  const after = setKeyIn(set, id, chord, { swap: swaps, mac: system.mac });
  const warning = [browserWarning(chord, row, system), caretWarning(chord, row, system), elsewhereWarning(set, after, system.mac)].filter(Boolean).join(" ");
  const warn = warning ? { warn: warning } : {};
  if (others.length === 0) return { kind: "ok", chord, ...warn };
  return { kind: "clash", chord, others, swaps, ...warn };
}

/** What Reset would do to a row, judged as recording its default would be (a clash offers the same ways out), or null
    when there's nothing to judge: its default is no key, which clashes with nothing. */
export function judgeReset(set: KeyboardSet, id: KeyId, system: KeySystem = keyPlatform): Recording | null {
  const row = rowOf(id);
  const def = row ? defaultChordOf(row, system.mac) : null;
  return def ? judgeRecording(set, id, def, system) : null;
}

/** Whether recording waits for a second key after this first one, to make a sequence ("Alt+G then x", "g then s"): any
    key a page can have may start one. A key the browser keeps, Tab or Esc is judged at once. */
export const waitsForSecondKey = (step: string): boolean => unavailableReason(step) === null;

/** What may happen while the recorder holds a first key: the wait runs out, focus leaves the row, or a key is pressed
    (`step`: chordFromEvent's, null for a lone modifier). */
export type PendingInput = { kind: "timeout" } | { kind: "focus-out" } | { kind: "key"; step: string | null };

/** What the recorder does with a first key it holds: keep it (saved as a one-key chord, judged as any recorded key),
    cancel (nothing changes), go on waiting, or record the sequence it starts. */
export type PendingNext = { act: "keep"; chord: string } | { act: "cancel" } | { act: "wait" } | { act: "sequence"; chord: string };

/**
 * The recorder's rule for a held first key: the wait running out, focus leaving the row, Tab or a plain Enter keep it;
 * a plain Esc cancels; a lone modifier goes on waiting; any other key is the sequence's second key. So Enter can't be
 * a sequence's second key, and nothing but Esc drops the first key.
 */
export function pendingKey(first: string, input: PendingInput): PendingNext {
  if (input.kind !== "key") return { act: "keep", chord: first };
  const { step } = input;
  if (step === null) return { act: "wait" };
  if (step === "Enter" || step === "Tab" || step === "Shift+Tab") return { act: "keep", chord: first };
  if (step === "Escape") return { act: "cancel" };
  return { act: "sequence", chord: `${first} ${step}` };
}

/** Said when a sequence's second key was pressed with Alt held: the dispatcher reads that step as a plain key. */
export const RELEASE_ALT = "Release Alt before the second key.";

/** RELEASE_ALT when a later step of the chord holds Alt (without Ctrl or ⌘), else null. */
function heldAltReason(raw: string): string | null {
  const steps = parseChord(raw);
  return steps && steps.slice(1).some((st) => st.alt && !st.mod) ? RELEASE_ALT : null;
}

/** "Alt+S is Settings." / "Alt+G then s starts Go to Settings and Go to Agents." — the clash in one sentence. */
export function clashSentence(r: Extract<Recording, { kind: "clash" }>, set: KeyboardSet, mac: boolean): string {
  const key = formatChord(r.chord, mac);
  const names = r.others.map((o) => o.label);
  const list = names.length <= 2 ? names.join(" and ") : `${names.slice(0, -1).join(", ")}, and ${names[names.length - 1]}`;
  const same = r.others.every((o) => chordIn(set, o, mac) === r.chord);
  return same ? `${key} is ${list}.` : `${key} clashes with ${list}: one key starts the other.`;
}

// ---- edits (pure: each returns a new document, or the refusal's sentence) ----

type Edit = { doc: KeyboardSets } | { error: string };

const withSet = (doc: KeyboardSets, id: string, fn: (s: KeyboardSet) => KeyboardSet): KeyboardSets => ({
  ...doc,
  sets: doc.sets.map((s) => (s.id === id ? fn(s) : s)),
});

/** Overrides with `id` set to `chord`; an override equal to the row's default on this system is dropped (the row is
    back to its default, on every system). */
function bind(overrides: Record<string, string | null>, row: KeyRow | undefined, id: string, chord: string | null, mac: boolean): Record<string, string | null> {
  const next = { ...overrides };
  if (row && chord === defaultChordOf(row, mac)) delete next[id];
  else next[id] = chord;
  return next;
}
/** One set with the row on `chord`: see setKey. */
function setKeyIn(s: KeyboardSet, id: KeyId, chord: string | null, opts: { swap?: boolean; mac: boolean }): KeyboardSet {
  const row = rowOf(id);
  const old = row ? chordIn(s, row, opts.mac) : null;
  const others = chord ? clashesIn(s, id, chord, opts.mac) : [];
  let overrides = bind(s.overrides, row, id, chord, opts.mac);
  others.forEach((o) => (overrides = bind(overrides, o, o.id, opts.swap && others.length === 1 ? old : null, opts.mac)));
  return { ...s, overrides };
}

/** The row takes `chord` (null: no key). Rows it clashes with: with `swap` and exactly one, that one takes the row's old
    key; otherwise they lose theirs. */
export function setKey(doc: KeyboardSets, setId: string, id: KeyId, chord: string | null, opts: { swap?: boolean; mac?: boolean } = {}): KeyboardSets {
  const mac = opts.mac ?? keyPlatform.mac;
  return withSet(doc, setId, (s) => setKeyIn(s, id, chord, { swap: opts.swap, mac }));
}

/** The row goes back to its default key (this system's), as setKey puts it: rows that hold that key lose it, or with
    `swap` the one other row takes the row's key before the reset. No two rows end up on one key. */
export function resetKey(doc: KeyboardSets, setId: string, id: KeyId, opts: { swap?: boolean; mac?: boolean } = {}): KeyboardSets {
  const mac = opts.mac ?? keyPlatform.mac;
  const row = rowOf(id);
  return setKey(doc, setId, id, row ? defaultChordOf(row, mac) : null, { swap: opts.swap, mac });
}

/** The row keeps the key it has and every row that clashes with it on this system loses its own: the way out of a
    standing clash. */
export function keepKey(doc: KeyboardSets, setId: string, id: KeyId, mac: boolean = keyPlatform.mac): KeyboardSets {
  // The row's own entry stays as it is, so its key doesn't change on the other system either.
  return withSet(doc, setId, (x) => {
    let overrides = { ...x.overrides };
    for (const o of standingClashes(x, mac).get(id) ?? []) overrides = bind(overrides, o, o.id, null, mac);
    return { ...x, overrides };
  });
}

/** Every row of the set goes back to its default. */
export const resetAllKeys = (doc: KeyboardSets, setId: string): KeyboardSets => withSet(doc, setId, (s) => ({ ...s, overrides: {} }));

/** Why a name can't be this set's, or null. `except`: the set being renamed. */
export function nameProblem(doc: KeyboardSets, raw: string, except?: string): string | null {
  const name = cleanSetName(raw);
  if (name === null) return raw.trim() ? "A set's name fits on one line, up to 40 characters." : "Give the set a name.";
  if (doc.sets.some((s) => s.id !== except && s.name.toLowerCase() === name.toLowerCase())) return `There's already a set called "${name}".`;
  return null;
}

function newId(doc: KeyboardSets, name: string): string {
  const base = name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 32) || "set";
  let id = base;
  for (let n = 2; doc.sets.some((s) => s.id === id); n++) id = `${base}-${n}`;
  return id;
}

/** A new set named `name`, holding a copy of the active set's overrides; it becomes the active one. */
export function addSet(doc: KeyboardSets, name: string): Edit {
  if (doc.sets.length >= MAX_SETS) return { error: `You can keep up to ${MAX_SETS} sets. Delete one first.` };
  const problem = nameProblem(doc, name);
  if (problem) return { error: problem };
  const clean = cleanSetName(name)!;
  const id = newId(doc, clean);
  return { doc: { active: id, sets: [...doc.sets, { id, name: clean, overrides: { ...activeSet(doc).overrides } }] } };
}

export function renameSet(doc: KeyboardSets, id: string, name: string): Edit {
  const problem = nameProblem(doc, name, id);
  if (problem) return { error: problem };
  return { doc: withSet(doc, id, (s) => ({ ...s, name: cleanSetName(name)! })) };
}

/** Why a set can't be deleted, or null: the last one stays. */
export const deleteRefusal = (doc: KeyboardSets): string | null => (doc.sets.length <= 1 ? "Sova keeps at least 1 set. Make another first." : null);

/** The set goes; when it was active, the first one left becomes active. */
export function deleteSet(doc: KeyboardSets, id: string): Edit {
  const refused = deleteRefusal(doc);
  if (refused) return { error: refused };
  const sets = doc.sets.filter((s) => s.id !== id);
  return { doc: { active: doc.active === id ? sets[0]!.id : doc.active, sets } };
}

export const chooseSet = (doc: KeyboardSets, id: string): KeyboardSets => (doc.sets.some((s) => s.id === id) ? { ...doc, active: id } : doc);

// ---- the document on this page ----

const [doc, setDoc] = createSignal<KeyboardSets | null>(null);
/** The keyboard sets as the server has them (reactive); null until the first load. */
export const keyboardSets = doc;

function show(next: KeyboardSets): void {
  setDoc(next);
  setOverrides(activeSet(next).overrides);
}

let saving = 0;

/** Read the sets from the server and put the active set's keys in force. A read while a save is in flight is dropped
    (the save's answer is newer). */
export async function loadKeyboardSets(background = false): Promise<KeyboardSets | null> {
  if (saving > 0) return doc();
  const next = await getKeyboardSets(background);
  if (saving === 0) show(next);
  return doc();
}

/** Show `next` at once and save it; the server's answer is put back. A refused save puts back what was there and throws
    (its message is the server's sentence). */
export async function saveKeyboardSets(next: KeyboardSets): Promise<KeyboardSets> {
  const before = doc();
  show(next);
  saving++;
  try {
    const saved = await putKeyboardSets(next);
    if (saving === 1) show(saved);
    return saved;
  } catch (err) {
    if (before) show(before);
    throw err;
  } finally {
    saving--;
  }
}

/** The palette's "Switch keyboard set…": make `id` the active set and save it. A failed save puts the set in force
    back and says so (the palette has closed by then). */
export async function chooseKeyboardSet(id: string): Promise<void> {
  const d = doc() ?? (await loadKeyboardSets().catch(() => null));
  if (!d || d.active === id || !d.sets.some((s) => s.id === id)) return;
  const name = d.sets.find((s) => s.id === id)!.name;
  try {
    await saveKeyboardSets(chooseSet(d, id));
    announce(`${name} is in force now.`);
  } catch (err) {
    announce(`Couldn't switch to ${name}. ${(err as Error).message}`);
  }
}

// ---- "Change key…" (the palette's row menu) ----

const [keyAsk, setKeyAsk] = createSignal<KeyId | null>(null);
/** The row Settings → Keyboard should start recording when it opens, or null. */
export const keyChangeRequest = keyAsk;
export const clearKeyChangeRequest = (): void => void setKeyAsk(null);

/** Open Settings → Keyboard listening for a new key for `id` (no id: just the tab, "Edit keys"). */
export function editKey(id?: KeyId): void {
  setKeyAsk(id && REBINDABLE.some((r) => r.id === id) ? id : null);
  openSettings("keyboard");
}

let started = false;
const RELOAD_GAP_MS = 2000;

/** Once per page (App): load the sets, and read them again, as a background read, whenever the page comes back
    to the front (lib/page-back). */
export function startKeyboardSets(): void {
  if (started || typeof window === "undefined") return;
  started = true;
  let last = Date.now();
  loadKeyboardSets().catch(() => {}); // the keys in force stay as they were
  onPageBack(() => {
    if (Date.now() - last < RELOAD_GAP_MS) return;
    last = Date.now();
    loadKeyboardSets(true).catch(() => {});
  });
}
