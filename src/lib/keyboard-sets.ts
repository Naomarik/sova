// Settings → Keyboard's keyboard sets on the page: the server's document (GET/PUT /api/settings/keybindings,
// shared/keyboard-sets.ts), the edits Settings → Keyboard makes to it, this browser's pick of the set in force (kept in
// localStorage, never on the server), and that set's overrides pushed into the key table (commands/keys
// `setOverrides`) on load, on every change, and when the page comes back (another tab or device may have changed
// them; nothing pushes settings to an open page).
//
// The edits are pure functions of the document (unit-tested in keyboard-sets.test.ts); `saveKeyboardSets` shows a
// change at once, sends it with the revision last read, and puts the server's answer back. A failed save puts back
// what the server holds: the saved keys, or another window's newer ones (STALE_LINE).
//
// For the palette: `keyboardSets()` (reactive; null until loaded) lists the sets, `activeSetId()` is the one in force
// here, `chooseKeyboardSet(id)` picks another for this browser (nothing is saved), and `editKey(id)` opens Settings →
// Keyboard recording that row's key ("Change key…").

import { createSignal } from "solid-js";
import { cleanSetName, MAX_SETS, type KeyboardSet, type KeyboardSets, type KeyboardSetsAnswer, type KeyboardSetsRefusal } from "../../shared/keyboard-sets";
import { defaultChordOf, KEYS, setOverrides, type KeyGroup, type KeyId, type KeyRow } from "../commands/keys";
import { ApiError, getKeyboardSets, putKeyboardSets } from "./api";
import { onPageBack } from "./page-back";
import { openSettings } from "./settings-nav";
import { readKey, removeKey, writeKey } from "./storage-keys";
import { announce } from "./ui-state";
import { browserUses, chordsClash, findConflicts, firesInTextEntry, formatChord, movesCaret, normalizeChord, optionTypesInField, parseChord, unavailableReason, type KeySystem } from "./key-bindings";
import { keyPlatform } from "./type-anywhere";

export type { KeyboardSet, KeyboardSets };

// ---- reading a set ----

/** The rows Settings → Keyboard lists: every row the person may rebind, in the table's order. */
export const REBINDABLE: readonly KeyRow[] = KEYS.filter((r) => r.rebindable);
export const GROUPS: readonly KeyGroup[] = ["Navigation", "Pages", "Chat", "Session details", "Settings"];

/** This browser's pick, `{id, name}` (the name, to say which set went if another device deletes it). */
export const KEYBOARD_SET_KEY = "sova:keyboard-set";
type Pick = { id: string; name: string };

function readPick(): Pick | null {
  try {
    const raw = readKey(localStorage, KEYBOARD_SET_KEY);
    const p = raw ? (JSON.parse(raw) as Partial<Pick>) : null;
    return p && typeof p.id === "string" && typeof p.name === "string" ? { id: p.id, name: p.name } : null;
  } catch {
    return null; // no localStorage (a test, a locked-down browser), or junk: the first set
  }
}

function writePick(p: Pick | null): void {
  setPick(p);
  try {
    if (p) writeKey(localStorage, KEYBOARD_SET_KEY, JSON.stringify(p));
    else removeKey(localStorage, KEYBOARD_SET_KEY);
  } catch {
    // No localStorage: the pick holds for this page only.
  }
}

const [pick, setPick] = createSignal<Pick | null>(readPick());

/** Forget this browser's pick: the first set is in force (a set deleted here that was the pick). */
export const forgetPick = (): void => writePick(null);

/** The set in force in this browser: its pick (`picked`, reactive by default), else the first set. The pick is never
    in the shared document, so each browser keeps its own. */
export const activeSet = (doc: KeyboardSets, picked: string | null = pick()?.id ?? null): KeyboardSet => doc.sets.find((s) => s.id === picked) ?? doc.sets[0]!;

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
    before saving a key that moves the caret (lib/key-bindings movesCaret) on a row that fires in text boxes. A key that
    moves it everywhere (Ctrl/⌘ with an arrow: Ctrl+← here, ⌘← on a Mac) names no system. */
export function caretWarning(chord: string, row: KeyRow | undefined, system: KeySystem): string | null {
  if (!firesInFieldOn(row, chord)) return null;
  const on = [movesCaret(chord, true) && "a Mac", movesCaret(chord, false) && "Windows and Linux"].filter(Boolean);
  if (on.length === 0) return null;
  const where = on.length === 1 ? ` on ${on[0]}` : "";
  return `${formatChord(chord, system.mac)} moves the caret in text boxes${where}; Sova takes it there for ${row!.label}.`;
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

/** A new set named `name`, holding a copy of `from`'s keys (the set in force here), its frozen defaults included. The page makes it this
    browser's pick once it is saved. */
export function addSet(doc: KeyboardSets, name: string, from: KeyboardSet = activeSet(doc)): Edit & { id?: string } {
  if (doc.sets.length >= MAX_SETS) return { error: `You can keep up to ${MAX_SETS} sets. Delete one first.` };
  const problem = nameProblem(doc, name);
  if (problem) return { error: problem };
  const clean = cleanSetName(name)!;
  const id = newId(doc, clean);
  return { doc: { sets: [...doc.sets, { id, name: clean, defaults: { ...from.defaults }, overrides: { ...from.overrides } }] }, id };
}

export function renameSet(doc: KeyboardSets, id: string, name: string): Edit {
  const problem = nameProblem(doc, name, id);
  if (problem) return { error: problem };
  return { doc: withSet(doc, id, (s) => ({ ...s, name: cleanSetName(name)! })) };
}

/** Why a set can't be deleted, or null: the last one stays. */
export const deleteRefusal = (doc: KeyboardSets): string | null => (doc.sets.length <= 1 ? "Sova keeps at least 1 set: make another to delete this one." : null);

/** The set goes. A browser whose pick it was uses the first set left (activeSet). */
export function deleteSet(doc: KeyboardSets, id: string): Edit {
  const refused = deleteRefusal(doc);
  if (refused) return { error: refused };
  return { doc: { sets: doc.sets.filter((s) => s.id !== id) } };
}

// ---- the document on this page ----

const [doc, setDoc] = createSignal<KeyboardSets | null>(null);
/** The keyboard sets as the server has them (reactive); null until the first load. */
export const keyboardSets = doc;

/** The id of the set in force in this browser (reactive), or null until the sets are loaded. */
export const activeSetId = (): string | null => {
  const d = doc();
  return d ? activeSet(d).id : null;
};

/** Said in Settings → Keyboard when another window's save refused this one's: the page shows the newer keys. */
export const STALE_LINE = "These keys were changed in another window. They've been reloaded; make your change again.";
/** Said in Settings → Keyboard while the saved file is a newer Sova's: the defaults are shown, and nothing is saved. */
export const NEWER_LINE = "These keys were saved by a newer Sova. This copy shows the default keys and can't change them until it's updated.";
/** Said once when the read found the saved file damaged (the server kept it aside). */
export const DAMAGED_LINE = "Your saved keyboard sets couldn't be read, so Sova set the file aside. The default keys are in force.";
/** Said when this browser's pick is gone from the sets (deleted in another window or on another device). */
export const fellBackLine = (gone: string, now: string): string => `${gone} was deleted in another window or on another device. ${now} is in force in this browser now.`;

const [notice, setNotice] = createSignal<string | null>(null);
/** A line Settings → Keyboard shows about what happened to the sets (another window's save, a deleted pick, a damaged
    file), or null. It stays until the next save or the next pick. */
export const keyboardNotice = notice;
export const clearKeyboardNotice = (): void => void setNotice(null);

const [newer, setNewer] = createSignal(false);
/** True while the saved file is a newer Sova's: the default keys are in force and Settings → Keyboard offers no edit. */
export const keysReadOnly = newer;

/** The revision and document the server last confirmed (a read, a save's answer, a refusal's document). A save carries
    this revision; a failed save puts this document back, so the page never shows older keys than are saved. */
let confirmed: { revision: number; document: KeyboardSets } | null = null;

/** Put `next` on the page and this browser's set in force. A pick that is gone from it falls back to the first set,
    and says so. */
function show(next: KeyboardSets): void {
  setDoc(next);
  const p = pick();
  const found = p && next.sets.find((s) => s.id === p.id);
  if (p && !found) {
    writePick(null);
    const now = next.sets[0]!.name;
    const line = fellBackLine(p.name, now);
    setNotice(line);
    announce(line);
  } else if (p && found && found.name !== p.name) writePick({ id: found.id, name: found.name }); // renamed elsewhere
  setOverrides(activeSet(next).overrides);
}

/** Take a read or a refusal's answer as the server's state. */
function accept(a: KeyboardSetsAnswer): void {
  confirmed = { revision: a.revision, document: a.document };
  setNewer(a.state === "newer");
  if (a.state === "damaged") setNotice(DAMAGED_LINE);
  show(a.document);
}

/** Saves waiting or in flight, and the chain that sends them one at a time (each carries the revision the one before
    it was saved at). */
let pending = 0;
let chain: Promise<unknown> = Promise.resolve();
/** Bumped by a failed save: the saves queued behind it were made from keys that are no longer shown, so they go. */
let epoch = 0;

/** Why a save didn't happen. `stale`: another window saved first (the page now shows its keys and STALE_LINE);
    `newer`: a newer Sova's file (NEWER_LINE); `refused`: the server's sentence, the page back to the saved keys;
    `dropped`: queued behind a save that failed, never sent (that one's error is the one to show). */
export class KeyboardSaveError extends Error {
  constructor(
    message: string,
    readonly kind: "stale" | "newer" | "refused" | "dropped",
  ) {
    super(message);
  }
}

/** Saves started on this page, ever: a read that a save started after is answered by that save (or its refusal),
    which is newer than the read, so the read's answer is dropped. */
let savesStarted = 0;

/** Read the sets from the server and put this browser's set in force. A read while a save waits or is in flight is
    not sent, and one whose answer arrives after a save started is dropped: the save's answer is newer (taking the
    read would put the page back on an older revision, and the next save would be refused as stale).
    `background`: a return to the page, not a click (lib/api). */
export async function loadKeyboardSets(background = false): Promise<KeyboardSets | null> {
  if (pending > 0) return doc();
  const at = savesStarted;
  const answer = await getKeyboardSets(background);
  if (pending === 0 && savesStarted === at) accept(answer);
  return doc();
}

/** Show `next` at once and save it, after any save before it, at the revision last confirmed. The server's answer is
    put back once nothing else waits. A refused save throws a KeyboardSaveError and leaves the page on the keys the
    server holds: the saved ones, or another window's newer ones (with STALE_LINE); saves queued behind it are dropped. */
export function saveKeyboardSets(next: KeyboardSets): Promise<KeyboardSets> {
  if (newer()) return Promise.reject(new KeyboardSaveError(NEWER_LINE, "newer"));
  // Nothing read yet (no revision to save from): nothing to show either, so nothing changes.
  if (!confirmed) return Promise.reject(new KeyboardSaveError("Your keyboard sets are still loading. Try again in a moment.", "refused"));
  show(next);
  setNotice(null);
  pending++;
  savesStarted++;
  const mine = epoch;
  const run = async (): Promise<KeyboardSets> => {
    try {
      if (mine !== epoch || !confirmed) throw new KeyboardSaveError("Not saved: an earlier change wasn't saved.", "dropped");
      let answer: KeyboardSetsAnswer;
      try {
        answer = await putKeyboardSets({ revision: confirmed.revision, document: next });
      } catch (err) {
        epoch++;
        throw refused(err);
      }
      confirmed = { revision: answer.revision, document: answer.document };
      if (pending === 1) show(answer.document);
      return answer.document;
    } finally {
      pending--;
    }
  };
  const p = chain.then(run);
  chain = p.catch(() => {});
  return p;
}

/** A failed PUT: the page goes back to what the server holds, and the error says why. */
function refused(err: unknown): KeyboardSaveError {
  const body = err instanceof ApiError && err.status === 409 ? (err.body as Partial<KeyboardSetsRefusal> | undefined) : undefined;
  if (body && (body.code === "stale" || body.code === "newer") && body.document && typeof body.revision === "number") {
    accept({ state: body.code === "newer" ? "newer" : "ok", revision: body.revision, document: body.document });
    if (body.code === "stale") setNotice(STALE_LINE);
    return new KeyboardSaveError(body.code === "stale" ? STALE_LINE : NEWER_LINE, body.code);
  }
  if (confirmed) show(confirmed.document);
  return new KeyboardSaveError((err as Error).message, "refused");
}

// ---- which set is in force here ----

/** Make set `id` the one in force in this browser. Nothing is saved to the server: other browsers keep their own. */
export function pickSet(id: string): KeyboardSet | null {
  const d = doc();
  const s = d?.sets.find((x) => x.id === id);
  if (!s) return null;
  writePick({ id: s.id, name: s.name });
  setNotice(null);
  setOverrides(s.overrides);
  return s;
}

/** The palette's "Switch keyboard set…": make `id` the set in force in this browser, and say so. */
export function chooseKeyboardSet(id: string): void {
  const d = doc();
  if (!d || activeSet(d).id === id) return;
  const s = pickSet(id);
  if (s) announce(`${s.name} is in force in this browser now.`);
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
    to the front (lib/page-back). Another tab of this browser picking a set puts it in force here too. */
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
  window.addEventListener("storage", (e) => {
    if (e.key !== KEYBOARD_SET_KEY) return;
    setPick(readPick());
    const d = doc();
    if (d) setOverrides(activeSet(d).overrides);
  });
}
