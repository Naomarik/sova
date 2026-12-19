// Settings → Keyboard's keyboard sets on the page: the server's document (GET/PUT /api/settings/keybindings,
// shared/keyboard-sets.ts), the edits Settings → Keyboard makes to it, this browser's pick of the set in force (kept in
// localStorage, never on the server), and that set's keys pushed into the key table (commands/keys `setKeysInForce`)
// on load, on every change, and when the page comes back (another tab or device may have changed them; nothing pushes
// settings to an open page).
//
// A set holds a key for every action: `overrides`, the keys the person chose, and `defaults`, Sova's defaults as they
// were when the set first saw each action (both systems' where they differ), completed by the server alone. A row's key
// comes from the set (its override, else its frozen default), so a release that moves a default moves nobody's key.
// This Sova's own defaults (`Release`) are what Reset puts back, and what keyboard-edits `movedRows` compares with to say that a
// default has changed. Every reading and edit takes the release as a parameter (default: this one), so a test can stand
// in a later one.
//
// The keys last in force here are kept in this browser too (REMEMBERED_KEY) and are in force from the moment this
// module loads until the sets arrive.
//
// What only Settings → Keyboard needs (judging a key, the edits, its words) is lib/keyboard-edits, so the first load
// doesn't carry it. `saveKeyboardSets` shows a change at once, sends it with the revision last read, and puts the
// server's answer back. A failed save puts back what the server holds: the saved keys, or another window's newer ones
// (STALE_LINE).
//
// For the palette: `keyboardSets()` (reactive; null until loaded) lists the sets, `activeSetId()` is the one in force
// here, `chooseKeyboardSet(id)` picks another for this browser (nothing is saved), and `editKey(id)` opens Settings →
// Keyboard recording that row's key ("Change key…").

import { createSignal } from "solid-js";
import { KEY_DEFAULTS, type DefaultChord } from "../../shared/key-defaults";
import { parseKeyboardPick, type KeyboardSet, type KeyboardSetPick, type KeyboardSets, type KeyboardSetsAnswer, type KeyboardSetsRefusal } from "../../shared/keyboard-sets";
import { cleanDefault, KEYS, setKeysInForce, type KeyId, type KeyRow, type KeyTable } from "../commands/keys";
import { ApiError, getKeyboardSets, putKeyboardSets } from "./api";
import { onPageBack } from "./page-back";
import { openSettings } from "./settings-nav";
import { readKey, removeKey, writeKey } from "./storage-keys";
import { announce } from "./ui-state";
import { chordForSystem } from "./key-bindings";
import { keyPlatform } from "./type-anywhere";

export type { KeyboardSet, KeyboardSets };

// ---- reading a set ----

/** The rows Settings → Keyboard lists: every row the person may rebind, in the table's order. */
export const REBINDABLE: readonly KeyRow[] = KEYS.filter((r) => r.rebindable);

/** A Sova release, as far as keys go: the default of each action it has, and those actions. */
export interface Release {
  defaults: Readonly<Record<string, DefaultChord>>;
  rows: readonly KeyRow[];
}
/** The Sova this page came from. */
export const RELEASE: Release = { defaults: KEY_DEFAULTS, rows: REBINDABLE };

/** This browser's pick, `{id, name}` (the name, to say which set went if another device deletes it). */
export const KEYBOARD_SET_KEY = "sova:keyboard-set";
type Pick = KeyboardSetPick;

function readPick(): Pick | null {
  try {
    return parseKeyboardPick(readKey(localStorage, KEYBOARD_SET_KEY));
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

/** This browser's pick right now (reactive), or null: the first set. The client source's read of `keyboard.set`. */
export const currentPick = (): Pick | null => pick();

/** Write this browser's pick as `keyboard.set` saves it: stored here alone (never on the server), in force at once.
    A pick that is gone from the sets falls back to the first set through `activeSet`. */
export function writePickChoice(p: Pick | null): void {
  writePick(p);
  setNotice(null);
  dropUndo();
  const d = doc();
  if (d) putInForce(activeSet(d));
}

/** Forget this browser's pick: the first set is in force (a set deleted here that was the pick). */
export const forgetPick = (): void => writePick(null);
/** The set in force in this browser: its pick (`picked`, reactive by default), else the first set. The pick is never
    in the shared document, so each browser keeps its own. */
export const activeSet = (doc: KeyboardSets, picked: string | null = pick()?.id ?? null): KeyboardSet => doc.sets.find((s) => s.id === picked) ?? doc.sets[0]!;

/** A rebindable row by its id. */
export const rowOf = (id: string, release: Release = RELEASE): KeyRow | undefined => release.rows.find((r) => r.id === id);

/** Whether a saved record holds the action itself. */
export const has = (o: object, id: string): boolean => Object.prototype.hasOwnProperty.call(o, id);
/** Whether the set holds frozen defaults. One that holds none (a newer Sova's file, a damaged one) reads this
    release's; in one that does, an action it lacks has no key until the server completes the set. */
export const isFrozen = (set: KeyboardSet): boolean => Object.keys(set.defaults).length > 0;
/** This release's default of an action, for both systems. */
export const releaseDefault = (id: string, release: Release): DefaultChord => release.defaults[id] ?? null;

/** A row's key in a set, for both systems: its override (which holds on every system), else its frozen default. */
function keyIn(set: KeyboardSet, id: string, release: Release): DefaultChord {
  if (has(set.overrides, id)) return cleanDefault(set.overrides[id]);
  if (has(set.defaults, id)) return cleanDefault(set.defaults[id]);
  return isFrozen(set) ? null : releaseDefault(id, release);
}

/** Every row's key in a set, for both systems: what the key table puts in force (commands/keys setKeysInForce). */
export const tableOf = (set: KeyboardSet, release: Release = RELEASE): KeyTable => Object.fromEntries(release.rows.map((r) => [r.id, keyIn(set, r.id, release)]));

// Every reading below takes `mac` (default: this browser's system): a few defaults go by the system, and the set's
// overrides hold on every system.

/** A row's chord in a set on this system, or null: no key. */
export const chordIn = (set: KeyboardSet, row: KeyRow, mac: boolean = keyPlatform.mac, release: Release = RELEASE): string | null => chordForSystem(keyIn(set, row.id, release), mac);

// ---- the keys last in force in this browser ----

/** The keys last in force here, in force again from the moment a page opens until the sets arrive. */
export const REMEMBERED_KEY = "sova:keyboard-keys";

/** Whether parsed storage is an object with entries. */
export const isRecord = (x: unknown): x is Record<string, unknown> => !!x && typeof x === "object" && !Array.isArray(x);

/** The remembered table, or null: none, or junk. An action it lacks has no key until the sets arrive, so one a newer
    Sova adds can't take a key someone uses in that instant. */
function readRemembered(): KeyTable | null {
  try {
    const raw: unknown = JSON.parse(readKey(localStorage, REMEMBERED_KEY) ?? "null");
    return isRecord(raw) && REBINDABLE.some((r) => has(raw, r.id)) ? (raw as KeyTable) : null;
  } catch {
    return null;
  }
}

const rememberedAtStart = readRemembered();
setKeysInForce(rememberedAtStart);
/** Whether this page opened on remembered keys rather than Sova's defaults (what is in force until the sets load). */
export const openedOnRemembered = rememberedAtStart !== null;

/** The set's keys in force on this page, and remembered for the next one (a newer Sova's file: not the stand-in's). */
function putInForce(set: KeyboardSet): void {
  const table = tableOf(set);
  setKeysInForce(table);
  if (newer()) return;
  try {
    writeKey(localStorage, REMEMBERED_KEY, JSON.stringify(table));
  } catch {
    // No localStorage: the next page opens on Sova's defaults.
  }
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
    and says so; a newer Sova's file is a stand-in here, so the pick waits for the update. */
function show(next: KeyboardSets): void {
  setDoc(next);
  const p = newer() ? null : pick();
  const found = p && next.sets.find((s) => s.id === p.id);
  if (p && !found) {
    writePick(null);
    const now = next.sets[0]!.name;
    const line = fellBackLine(p.name, now);
    setNotice(line);
    announce(line);
  } else if (p && found && found.name !== p.name) writePick({ id: found.id, name: found.name }); // renamed elsewhere
  putInForce(activeSet(next));
}

/** The set Reset All Keys put on Sova's defaults, as it was before, and the revision the reset was saved at; null when
    there's nothing to undo. It goes at the next save or pick, and when a read brings another window's save, so Undo
    can't write over later work. */
const [undo, setUndo] = createSignal<{ before: KeyboardSet; revision: number } | null>(null);
/** The set Undo would put back (reactive), or null. */
export const undoableReset = (): KeyboardSet | null => undo()?.before ?? null;
/** Bumped whenever the offer goes: a reset still being saved then makes none. */
let undoTurn = 0;
function dropUndo(): void {
  undoTurn++;
  setUndo(null);
}

/** What the last accepted answer holds: the revision and document the server last confirmed (a read or a save's
    answer), or null before the first read. The form's read and write read this (the client source's confirmed read). */
export const confirmedSets = (): { revision: number; document: KeyboardSets } | null => confirmed;

/** Take a read or a save's answer through the module (as loadKeyboardSets and saveKeyboardSets do): confirmed,
    read-only, damaged notice, the sets shown with this browser's pick fallback, and the keys put in force. The form's
    read and write hand it every answer, so the page's own save is the only path. */
export function applyKeyboardSetsAnswer(a: KeyboardSetsAnswer): void {
  accept(a);
}

/** Show the last confirmed document again: the keys in force go back to it (a failed save). */
export function restoreConfirmed(): void {
  if (confirmed) show(confirmed.document);
}

/** A line in Settings → Keyboard's notice slot (the saved file changed elsewhere while this save ran). */
export const setKeyboardNotice = (line: string | null): void => void setNotice(line);

/** A save through the page's form starts: any Undo offer goes, an old notice clears, and a background read that runs
    meanwhile is dropped (it would put an older answer over this save's). Call the answer when the save is over. */
export function noteSetsSaveStarted(): () => void {
  dropUndo();
  setNotice(null);
  pending++;
  savesStarted++;
  return () => {
    pending--;
  };
}

/** Offer Undo of Reset All Keys (the one set as it was), at the revision the landed save was at. */
export function offerResetUndo(before: KeyboardSet): void {
  if (confirmed) setUndo({ before, revision: confirmed.revision });
}

/** Take a read or a refusal's answer as the server's state. */
function accept(a: KeyboardSetsAnswer): void {
  if (undo() && undo()!.revision !== a.revision) dropUndo();
  confirmed = { revision: a.revision, document: a.document };
  setNewer(a.state === "newer");
  if (a.state === "damaged") {
    writePick(null); // its set went with the file, which is what the page says
    setNotice(DAMAGED_LINE);
  }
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
  dropUndo();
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
    if (body.code === "newer" && confirmed) show(confirmed.document); // what this browser remembers: never the unsaved keys
    accept({ state: body.code === "newer" ? "newer" : "ok", revision: body.revision, document: body.document });
    if (body.code === "stale") setNotice(STALE_LINE);
    return new KeyboardSaveError(body.code === "stale" ? STALE_LINE : NEWER_LINE, body.code);
  }
  if (confirmed) show(confirmed.document);
  return new KeyboardSaveError((err as Error).message, "refused");
}

/** Save `next`, then offer Undo of it: `before`, the one set it changed, as it was (Reset All Keys). */
export async function saveWithUndo(next: KeyboardSets, before: KeyboardSet): Promise<void> {
  const saving = saveKeyboardSets(next);
  const turn = undoTurn;
  await saving;
  if (turn === undoTurn && confirmed) setUndo({ before, revision: confirmed.revision });
}

/** The set as it was before Reset All Keys, through the ordinary save (so an out-of-date one is refused as ever). A save
    that failed for another reason leaves the offer where it was. */
export async function undoReset(): Promise<void> {
  const offer = undo();
  const d = doc();
  if (!offer || !d) return;
  const saving = saveKeyboardSets({ ...d, sets: d.sets.map((x) => (x.id === offer.before.id ? offer.before : x)) });
  const turn = undoTurn;
  try {
    await saving;
  } catch (err) {
    if (err instanceof KeyboardSaveError && err.kind === "refused" && turn === undoTurn) setUndo(offer);
    throw err;
  }
}

// ---- which set is in force here ----

/** Make set `id` the one in force in this browser. Nothing is saved to the server: other browsers keep their own. */
export function pickSet(id: string): KeyboardSet | null {
  const d = doc();
  const s = d?.sets.find((x) => x.id === id);
  if (!s) return null;
  writePick({ id: s.id, name: s.name });
  setNotice(null);
  dropUndo();
  putInForce(s);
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
    dropUndo();
    const d = doc();
    if (d) putInForce(activeSet(d));
  });
}
