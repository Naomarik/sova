// What Settings → Keyboard does with a keyboard set (lib/keyboard-sets holds the sets, reads a key out of one and puts
// them in force): the list and its search, the clashes, what a recorded key or a Reset would do, the edits, and the
// words about Sova's defaults. Pure functions of the document, each taking the release (default: this one) and the
// system as parameters, so a test can stand in a later Sova and either system; only what this browser dismissed is
// kept (localStorage). Loaded with the tab, never on the first load: an app-wide module imports lib/keyboard-sets.

import { createComputed, createMemo, createSignal, on, type Signal } from "solid-js";
import type { DefaultChord } from "../../shared/key-defaults";
import { cleanSetName, MAX_SETS, type KeyboardSet, type KeyboardSets } from "../../shared/keyboard-sets";
import { cleanDefault, type KeyGroup, type KeyId, type KeyRow } from "../commands/keys";
import { browserUses, chordForSystem, chordsClash, findConflicts, firesInTextEntry, formatChord, movesCaret, normalizeChord, optionTypesInField, parseChord, unavailableReason, type KeySystem } from "./key-bindings";
import { activeSet, activeSetId, chordIn, has, isFrozen, isRecord, keyboardSets, keysReadOnly, RELEASE, releaseDefault, rowOf, saveWithUndo, type Release } from "./keyboard-sets";
import { readKey, writeKey } from "./storage-keys";
import { keyPlatform } from "./type-anywhere";

// ---- what is open about the set in force ----

/** Run `fn` each time another set comes into force here, or the keys become read-only (or can be changed again). Not
    when the same set is read again or saved: the memo compares which set it is. */
export function onSetChange(fn: () => void): void {
  const which = createMemo(() => `${activeSetId()} ${keysReadOnly()}`);
  createComputed(on(which, fn, { defer: true }));
}

/** A signal for something open about the set in force (a name being typed, a question, a key being judged): empty again
    as soon as another set comes into force, picked here, in another tab or because this one was deleted, or the keys
    become read-only. So nothing asked about one set is ever answered for another. */
export function createAboutSet<T>(): Signal<T | null> {
  const signal = createSignal<T | null>(null);
  onSetChange(() => signal[1](null));
  return signal;
}

// ---- reading a set ----

export const GROUPS: readonly KeyGroup[] = ["Navigation", "Pages", "Chat", "Session details", "Settings"];

/** Whether the row's key differs from this release's default on this system: whether it has a Reset. */
export const changedIn = (set: KeyboardSet, row: KeyRow, mac: boolean = keyPlatform.mac, release: Release = RELEASE): boolean =>
  chordIn(set, row, mac, release) !== chordForSystem(releaseDefault(row.id, release), mac);

/** The rows whose key the person chose (a key lost or swapped in a clash included). */
export const chosenRows = (set: KeyboardSet, release: Release = RELEASE): KeyRow[] => release.rows.filter((r) => has(set.overrides, r.id));

/** Whether the row's frozen default here isn't this release's, whatever its key is. */
const defaultMoved = (set: KeyboardSet, row: KeyRow, mac: boolean, release: Release): boolean =>
  has(set.defaults, row.id) && chordForSystem(cleanDefault(set.defaults[row.id]), mac) !== chordForSystem(releaseDefault(row.id, release), mac);

/** The rows still on a default this release has changed on this system: the ones Settings → Keyboard counts and notes.
    A new action whose key was taken when it arrived (so it got none) is one of them. */
export const movedRows = (set: KeyboardSet, mac: boolean = keyPlatform.mac, release: Release = RELEASE): KeyRow[] =>
  release.rows.filter((r) => !has(set.overrides, r.id) && defaultMoved(set, r, mac, release));

export interface ShownRow {
  row: KeyRow;
  chord: string | null;
  changed: boolean;
}

/** The rows grouped, filtered by `query`: every word must be in the action's name, what it does, its group or its key.
    `only`: the rows Show Them narrowed the list to. */
export function shownGroups(set: KeyboardSet, query: string, mac: boolean, opts: { only?: ReadonlySet<KeyId> | null; release?: Release } = {}): { group: KeyGroup; rows: ShownRow[] }[] {
  const release = opts.release ?? RELEASE;
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const listed = release.rows.filter((r) => !opts.only || opts.only.has(r.id));
  const rows = listed.map((row) => ({ row, chord: chordIn(set, row, mac, release), changed: changedIn(set, row, mac, release) })).filter(({ row, chord }) => {
    const hay = `${row.label} ${row.does} ${row.group} ${formatChord(chord, mac)} ${chord ?? ""}`.toLowerCase();
    return words.every((w) => hay.includes(w));
  });
  return GROUPS.map((group) => ({ group, rows: rows.filter((r) => r.row.group === group) })).filter((g) => g.rows.length > 0);
}

/** The other rows a chord would clash with in this set: the same key, or one starts the other. */
export function clashesIn(set: KeyboardSet, id: KeyId, chord: string, mac: boolean = keyPlatform.mac, release: Release = RELEASE): KeyRow[] {
  return release.rows.filter((r) => r.id !== id && chordsClash(chord, chordIn(set, r, mac, release)));
}

/** The pairs of rows that share a key in this set on a system (`mac`), or where one row's key starts the other's. On a
    system where that holds, only one of the two runs. */
export function clashPairs(set: KeyboardSet, mac: boolean, release: Release = RELEASE): { a: KeyRow; b: KeyRow }[] {
  return findConflicts(release.rows.map((r) => [r.id, chordIn(set, r, mac, release)] as const)).map((p) => ({ a: rowOf(p.a, release)!, b: rowOf(p.b, release)! }));
}

/** The clashes a set already has on this system, by row: each row and the rows it clashes with. A set made on another
    system can hold one (its key may be this system's default of another row); Settings → Keyboard shows them. */
export function standingClashes(set: KeyboardSet, mac: boolean = keyPlatform.mac, release: Release = RELEASE): Map<KeyId, KeyRow[]> {
  const out = new Map<KeyId, KeyRow[]>();
  const add = (x: KeyRow, y: KeyRow) => out.set(x.id, [...(out.get(x.id) ?? []), y]);
  for (const { a, b } of clashPairs(set, mac, release)) add(a, b), add(b, a);
  return out;
}

/** The systems that read `mac`'s defaults, as a sentence names them. */
const systemsOf = (mac: boolean) => (mac ? "a Mac" : "Windows and Linux");

/** "On Windows and Linux, Worktrees and Session details would both be Alt+Shift+D, so one of them would do nothing
    there." or null: the clashes an edit would make on the other system (whose defaults differ), said before it's saved. */
export function elsewhereWarning(before: KeyboardSet, after: KeyboardSet, mac: boolean, release: Release = RELEASE): string | null {
  const other = !mac;
  const had = new Set(clashPairs(before, other, release).map(({ a, b }) => `${a.id} ${b.id}`));
  const fresh = clashPairs(after, other, release).filter(({ a, b }) => !had.has(`${a.id} ${b.id}`));
  if (fresh.length === 0) return null;
  const fmt = (c: string | null) => formatChord(c, other);
  const pairs = fresh.map(({ a, b }) => {
    const ca = chordIn(after, a, other, release);
    const cb = chordIn(after, b, other, release);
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
  | { kind: "ok"; /** null: a Reset to no key. */ chord: string | null; warn?: string };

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

export function judgeRecording(set: KeyboardSet, id: KeyId, raw: string, system: KeySystem = keyPlatform, release: Release = RELEASE): Recording {
  const chord = normalizeChord(raw);
  const why = heldAltReason(raw) ?? unavailableReason(chord ?? raw) ?? (chord ? widgetKeyReason(chord) : null);
  if (!chord || why) return { kind: "refused", why: why ?? "That isn't a key Sova can use." };
  const row = rowOf(id, release);
  if (row && chordIn(set, row, system.mac, release) === chord) return { kind: "same" };
  return judgeChord(set, id, chord, system, release, (swap) => setKeyIn(set, id, chord, { swap, mac: system.mac, release }));
}

/** A key a row would take, judged on the set that saving it makes (`after`, as the way out the person is offered,
    swap or not, saves it). */
function judgeChord(set: KeyboardSet, id: KeyId, chord: string, system: KeySystem, release: Release, after: (swap: boolean) => KeyboardSet): Recording {
  const row = rowOf(id, release);
  const others = clashesIn(set, id, chord, system.mac, release);
  const swaps = others.length === 1 && !!row && chordIn(set, row, system.mac, release) !== null;
  const warning = [browserWarning(chord, row, system), caretWarning(chord, row, system), elsewhereWarning(set, after(swaps), system.mac, release)].filter(Boolean).join(" ");
  const warn = warning ? { warn: warning } : {};
  if (others.length === 0) return { kind: "ok", chord, ...warn };
  return { kind: "clash", chord, others, swaps, ...warn };
}

/** What Reset would do to a row, judged as recording its default would be (a clash offers the same ways out) but on the
    set Reset saves, which takes this release's default on both systems. null: nothing to say (its default here is no
    key, and no clash comes of it on the other system). */
export function judgeReset(set: KeyboardSet, id: KeyId, system: KeySystem = keyPlatform, release: Release = RELEASE): Recording | null {
  const def = chordForSystem(releaseDefault(id, release), system.mac);
  const after = (swap: boolean) => resetKeyIn(set, id, { swap, mac: system.mac, release });
  if (def) return judgeChord(set, id, def, system, release, after);
  const warn = elsewhereWarning(set, after(false), system.mac, release);
  return warn ? { kind: "ok", chord: null, warn } : null;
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
export function clashSentence(r: Extract<Recording, { kind: "clash" }>, set: KeyboardSet, mac: boolean, release: Release = RELEASE): string {
  const key = formatChord(r.chord, mac);
  const names = r.others.map((o) => o.label);
  const list = names.length <= 2 ? names.join(" and ") : `${names.slice(0, -1).join(", ")}, and ${names[names.length - 1]}`;
  const same = r.others.every((o) => chordIn(set, o, mac, release) === r.chord);
  return same ? `${key} is ${list}.` : `${key} clashes with ${list}: one key starts the other.`;
}

/**
 * What Settings → Keyboard asks before it saves a judged key, above Use It Anyway (or Reset Anyway), Swap Keys or Use It
 * Here: the warning of a key this system's browser or the system keeps, or the clash, its warning and what taking it
 * does (`current`: the row's key now, which Swap gives the other row). Null: nothing to ask. Settings' declaration of
 * the keys names this as the words it asks in (shared/settings/keyboard.ts).
 */
export function recordingQuestion(rec: Recording, set: KeyboardSet, current: string | null, mac: boolean = keyPlatform.mac, release: Release = RELEASE): string | null {
  if (rec.kind === "ok") return rec.warn ?? null;
  if (rec.kind !== "clash") return null;
  const then = rec.swaps
    ? `Swap, and ${rec.others[0]!.label} takes ${formatChord(current, mac)}.`
    : `Use it here, and ${rec.others.length === 1 ? rec.others[0]!.label : "those"} lose${rec.others.length === 1 ? "s" : ""} ${rec.others.length === 1 ? "its key" : "their keys"}.`;
  return `${clashSentence(rec, set, mac, release)} ${rec.warn ? `${rec.warn} ` : ""}${then}`;
}

// ---- edits (pure: each returns a new document, or the refusal's sentence) ----

type Edit = { doc: KeyboardSets } | { error: string };

const withSet = (doc: KeyboardSets, id: string, fn: (s: KeyboardSet) => KeyboardSet): KeyboardSets => ({
  ...doc,
  sets: doc.sets.map((s) => (s.id === id ? fn(s) : s)),
});

/** Whether a default reads `chord` on this system. "No key" must hold on both: an override of no key does. */
const reads = (d: DefaultChord, chord: string | null, mac: boolean): boolean => (chord === null ? !chordForSystem(d, true) && !chordForSystem(d, false) : chordForSystem(d, mac) === chord);

/** The default under a row's override in this set, or undefined in a frozen set that lacks the row. */
const defaultUnder = (s: KeyboardSet, id: string, release: Release): DefaultChord | undefined =>
  has(s.defaults, id) ? cleanDefault(s.defaults[id]) : isFrozen(s) ? undefined : releaseDefault(id, release);

/** The row off its override, on the default under it. */
function dropOverride(s: KeyboardSet, id: string): KeyboardSet {
  const { [id]: _gone, ...overrides } = s.overrides;
  return { ...s, overrides };
}

/** The row on a key the set gives it: an override, or none when that is the frozen default under it. */
function give(s: KeyboardSet, id: string, chord: string | null, mac: boolean, release: Release): KeyboardSet {
  const under = defaultUnder(s, id, release);
  return under !== undefined && reads(under, chord, mac) ? dropOverride(s, id) : { ...s, overrides: { ...s.overrides, [id]: chord } };
}

/** The row on this release's default, on both systems, and no longer a key the person chose. A set with no frozen
    defaults takes the whole release's with it, since a frozen set gives an action it lacks no key. */
const toRelease = (s: KeyboardSet, id: string, release: Release): KeyboardSet => ({
  ...dropOverride(s, id),
  defaults: { ...(isFrozen(s) ? s.defaults : allDefaults(release)), [id]: releaseDefault(id, release) },
});
const allDefaults = (release: Release): Record<string, DefaultChord> => Object.fromEntries(release.rows.map((r) => [r.id, releaseDefault(r.id, release)]));

/**
 * One set after an edit of its keys, every edit's last step: an action the set holds and this release has no row for (a
 * newer Sova's, in a window opened before the update) gives way to the keys the edit brings in. The page can't show or
 * ask about a clash with it, so on each system where its frozen default would share a key with one, it is left with no
 * key. A clash that stood before the edit stays, and so does a key somebody chose for it.
 */
function editKeys(doc: KeyboardSets, setId: string, release: Release, edit: (s: KeyboardSet) => KeyboardSet): KeyboardSets {
  return withSet(doc, setId, (before) => {
    const after = edit(before);
    const defaults = { ...after.defaults };
    for (const id of Object.keys(defaults).filter((id) => !rowOf(id, release) && !has(after.overrides, id))) {
      const own = cleanDefault(defaults[id]);
      const was = has(before.overrides, id) ? cleanDefault(before.overrides[id]) : own;
      const half = (mac: boolean) => {
        const key = chordForSystem(own, mac);
        const stood = key === chordForSystem(was, mac) ? release.rows.map((r) => chordIn(before, r, mac, release)) : [];
        return release.rows.map((r) => chordIn(after, r, mac, release)).some((c) => chordsClash(key, c) && !stood.includes(c)) ? null : key;
      };
      const [mac, other] = [half(true), half(false)];
      if (mac !== chordForSystem(own, true) || other !== chordForSystem(own, false)) defaults[id] = mac === other ? mac : { mac, other };
    }
    return { ...after, defaults };
  });
}

type EditOpts = { swap?: boolean; mac: boolean; release: Release };

/** The rows `id`'s new key clashes with: with `swap` and exactly one, it takes the row's old key; otherwise they lose
    theirs. */
function displace(s: KeyboardSet, others: readonly KeyRow[], old: string | null, opts: EditOpts): KeyboardSet {
  return others.reduce((set, o) => give(set, o.id, opts.swap && others.length === 1 ? old : null, opts.mac, opts.release), s);
}

/** One set with the row on `chord`: see setKey. */
function setKeyIn(s: KeyboardSet, id: KeyId, chord: string | null, opts: EditOpts): KeyboardSet {
  const { mac, release } = opts;
  const row = rowOf(id, release);
  const old = row ? chordIn(s, row, mac, release) : null;
  const others = chord ? clashesIn(s, id, chord, mac, release) : [];
  // The frozen default first: recording it only drops the override, and the other system's key stays where it was.
  const under = defaultUnder(s, id, release);
  const wasUnder = under !== undefined && reads(under, chord, mac);
  const next = !wasUnder && row && reads(releaseDefault(id, release), chord, mac) ? toRelease(s, id, release) : give(s, id, chord, mac, release);
  return displace(next, others, old, opts);
}

/** The row takes `chord` (null: no key). Its frozen default drops the override; this release's default is a Reset;
    anything else is an override. Rows it clashes with: with `swap` and exactly one, that one takes the row's old key;
    otherwise they lose theirs. */
export function setKey(doc: KeyboardSets, setId: string, id: KeyId, chord: string | null, opts: Partial<EditOpts> = {}): KeyboardSets {
  const o = editOpts(opts);
  return editKeys(doc, setId, o.release, (s) => setKeyIn(s, id, chord, o));
}
const editOpts = (o: Partial<EditOpts>): EditOpts => ({ swap: o.swap, mac: o.mac ?? keyPlatform.mac, release: o.release ?? RELEASE });

/** One set with the row reset: see resetKey. */
function resetKeyIn(s: KeyboardSet, id: KeyId, opts: EditOpts): KeyboardSet {
  const { mac, release } = opts;
  const row = rowOf(id, release);
  const chord = chordForSystem(releaseDefault(id, release), mac);
  const others = chord ? clashesIn(s, id, chord, mac, release) : [];
  return displace(toRelease(s, id, release), others, row ? chordIn(s, row, mac, release) : null, opts);
}

/** The row goes to this release's default, on both systems. Rows that hold that key here lose it, or with `swap` the one
    other row takes the row's key before the reset. No two rows end up on one key. */
export function resetKey(doc: KeyboardSets, setId: string, id: KeyId, opts: Partial<EditOpts> = {}): KeyboardSets {
  const o = editOpts(opts);
  return editKeys(doc, setId, o.release, (s) => resetKeyIn(s, id, o));
}

/** The row keeps the key it has and every row that clashes with it on this system loses its own: the way out of a
    standing clash. */
export function keepKey(doc: KeyboardSets, setId: string, id: KeyId, mac: boolean = keyPlatform.mac, release: Release = RELEASE): KeyboardSets {
  // The row's own entry stays as it is, so its key doesn't change on the other system either.
  return editKeys(doc, setId, release, (s) => displace(s, standingClashes(s, mac, release).get(id) ?? [], null, { mac, release }));
}

/** Every row of the set goes to this release's defaults, on both systems. A frozen default of an action this release
    doesn't have stays, where no key of these takes it. */
export const resetAllKeys = (doc: KeyboardSets, setId: string, release: Release = RELEASE): KeyboardSets =>
  editKeys(doc, setId, release, (s) => ({ ...s, defaults: { ...s.defaults, ...allDefaults(release) }, overrides: {} }));

/** resetAllKeys on the sets this page shows, saved; then Undo is on offer (keyboard-sets undoReset). */
export async function resetAllSaved(setId: string): Promise<void> {
  const d = keyboardSets();
  const before = d?.sets.find((s) => s.id === setId);
  if (d && before) await saveWithUndo(resetAllKeys(d, setId), before);
}

/** Whether Reset All Keys would change the set, on either system. */
export const canResetAll = (set: KeyboardSet, release: Release = RELEASE): boolean =>
  chosenRows(set, release).length > 0 || [true, false].some((mac) => movedRows(set, mac, release).length > 0);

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

/** A new set named `name`, an exact copy of `from` (the set in force here): the keys chosen and the frozen defaults.
    The page makes it this browser's pick once it is saved. */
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

// ---- what Settings → Keyboard says about a set's defaults ----

const count = (n: number) => `${n} ${n === 1 ? "key" : "keys"}`;

/** The line above the picker when this release has changed defaults the set still holds. */
export const movedLine = (n: number, name: string): string => `Sova's defaults have changed for ${count(n)} since ${name} was saved.`;
export const NOT_MOVED_LINE = "Your keys haven't moved.";

/** "Sova's default is now Alt+J." under a moved row. */
export const movedNote = (row: KeyRow, mac: boolean = keyPlatform.mac, release: Release = RELEASE): string =>
  `Sova's default is now ${formatChord(chordForSystem(releaseDefault(row.id, release), mac), mac) || "no key"}.`;

/** Reset All Keys' question. The counts are this system's; what changes only on the other one is named after them, or
    first when nothing changes here. */
export function resetAllQuestion(set: KeyboardSet, mac: boolean = keyPlatform.mac, release: Release = RELEASE): string {
  const chosen = chosenRows(set, release).length;
  const here = movedRows(set, mac, release);
  const away = movedRows(set, !mac, release).filter((r) => !here.includes(r)).length;
  const rest = `Your other sets stay. To keep a copy of these keys, use New Set first.`;
  const there = `On ${systemsOf(!mac)}`;
  if (chosen === 0 && here.length === 0) return `${there}, ${count(away)} in ${set.name} ${away === 1 ? "goes" : "go"} to Sova's newer ${away === 1 ? "default" : "defaults"}. No key changes on this system. ${rest}`;
  const parts = [chosen > 0 && `the ${chosen} you chose`, here.length > 0 && `the ${here.length} whose default has changed`].filter(Boolean).join(" and ");
  const also = away > 0 ? ` ${there}, ${away} more ${away === 1 ? "key goes" : "keys go"} to Sova's newer ${away === 1 ? "default" : "defaults"}.` : "";
  return `Every key in ${set.name} goes to Sova's defaults: ${parts}.${also} ${rest}`;
}

/** Delete Set's question: only the keys the person chose are theirs to lose. */
export function deleteQuestion(set: KeyboardSet, release: Release = RELEASE): string {
  const n = chosenRows(set, release).length;
  return n > 0 ? `${set.name} and the ${count(n)} you chose in it go away. Your other sets stay.` : `${set.name} goes away. Your other sets stay.`;
}

/** The changed defaults this browser was told of and dismissed: set id → action id → the default dismissed. The line
    stays away while every moved row is there with the default it has now, so resetting a row doesn't bring it back and
    a default that changes again does. */
export const DISMISSED_KEY = "sova:keyboard-defaults-dismissed";
export type Dismissed = Record<string, Record<string, string | null>>;

function readDismissed(): Dismissed {
  try {
    const raw: unknown = JSON.parse(readKey(localStorage, DISMISSED_KEY) ?? "null");
    return isRecord(raw) ? (Object.fromEntries(Object.entries(raw).filter(([, v]) => isRecord(v))) as Dismissed) : {};
  } catch {
    return {}; // no localStorage, or junk: nothing dismissed
  }
}
const [dismissed, setDismissed] = createSignal<Dismissed>(readDismissed());
// Dismissed in another tab of this browser: here too.
if (typeof window !== "undefined") window.addEventListener("storage", (e) => void (e.key === DISMISSED_KEY && setDismissed(readDismissed())));
function writeDismissed(d: Dismissed): void {
  setDismissed(d);
  try {
    writeKey(localStorage, DISMISSED_KEY, JSON.stringify(d));
  } catch {
    // No localStorage: dismissed for this page only.
  }
}

/** `seen` with the set's changed defaults in it, the ones under a chosen key included (that row can come back to it). */
export function dismissIn(seen: Dismissed, set: KeyboardSet, mac: boolean, release: Release = RELEASE): Dismissed {
  const now = release.rows.filter((r) => defaultMoved(set, r, mac, release)).map((r) => [r.id, chordForSystem(releaseDefault(r.id, release), mac)] as const);
  return { ...seen, [set.id]: { ...seen[set.id], ...Object.fromEntries(now) } };
}

/** Whether the line about changed defaults shows for this set. */
export function tellsMoved(set: KeyboardSet, seen: Dismissed = dismissed(), mac: boolean = keyPlatform.mac, release: Release = RELEASE): boolean {
  const mine = seen[set.id] ?? {};
  return movedRows(set, mac, release).some((r) => !has(mine, r.id) || mine[r.id] !== chordForSystem(releaseDefault(r.id, release), mac));
}

/** Hide the line about this set's changed defaults in this browser until one changes again. */
export const dismissMoved = (set: KeyboardSet): void => writeDismissed(dismissIn(dismissed(), set, keyPlatform.mac));

/** A set just made can take the id of one deleted: it starts with nothing dismissed. */
export function forgetDismissed(id: string): void {
  const { [id]: gone, ...rest } = dismissed();
  if (gone) writeDismissed(rest);
}
