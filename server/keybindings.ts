// Settings → Keyboard's keyboard sets (shared/keyboard-sets.ts): kept in `<state root>/keyboard-sets.json`, so every
// device on this server shows the same sets. Which set is in force is each browser's own pick (src/lib/keyboard-sets),
// never saved here.
//
// GET answers `{state, revision, document}`: the saved sets (one "Default" set with no chosen key when none is saved),
// the revision they were saved at, and whether the file read cleanly (`ok`), was saved by a newer Sova (`newer`: the
// default document, and saves are refused) or was damaged and kept aside (`damaged`: the default document, once).
//
// A set freezes the default of every action (server/keyboard-fill.ts), so a later release's defaults move nobody's keys.
// The read does it: a missing file, a version 1 file, a set saved before defaults were frozen, or an action a set has
// never held is completed and written back, at the same revision, the first time anything reads the sets (any caller's
// GET: it is the server's own upkeep, not that caller's change). A read that completes nothing writes nothing; when the
// write fails the answer is complete all the same, and the next read tries again. A newer, damaged or unreadable file is
// answered as it was found and never completed or written by a read.
//
// PUT `{revision, document}` replaces the whole document after `checkKeyboardSets`, only when `revision` is the saved
// one, and completes it first: a default the saved set froze and the save lacks is taken from the saved set. An
// out-of-date save answers 409 `{code: "stale"}` with the saved document, a newer Sova's file 409
// `{code: "newer"}` with the default one. A body over 4 MB is refused unread.
//
// Access: past Sova's gate, any caller here may read and change them. Over the mesh, reading needs the `sessions`
// grant and changing them the `admin` grant (server/mesh/access.ts, `settings`). Extension keys can't write here.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { inForce } from "../shared/settings/in-force";
import type { InForceOf } from "../shared/settings-kit/read-point";
import { KEYBOARD } from "../shared/settings/keyboard";
import {
  checkKeyboardSets,
  defaultKeyboardSets,
  KEYBOARD_SETS_MAX_BYTES,
  type KeyboardSets,
  type KeyboardSetsAnswer,
  type KeyboardSetsRefusal,
} from "../shared/keyboard-sets";
import { fillDefaults, THIS_RELEASE, type KeyRelease } from "./keyboard-fill";
import { readStore, StoreBlockedError, writeJsonStore, type StoreParse } from "./state-file";
import { stateRoot } from "./state-root";

export const KEYBOARD_SETS_FILE = "keyboard-sets.json";
/** 2: `{version, revision, sets}`. 1 (never released) also held `active`, the set in force Sova-wide; it is read as
    revision 0 and its `active` is ignored: each browser picks its own set now. */
const VERSION = 2;

export const keyboardSetsPath = (): string => join(stateRoot(), KEYBOARD_SETS_FILE);

interface Saved {
  revision: number;
  document: KeyboardSets;
}

/** `{version: 2, revision, sets}`, or a version 1 file (`{version: 1, active, sets}`, revision 0). A higher version is
    a newer Sova's (writes refused); anything the check refuses is damaged. */
export function parseKeyboardSetsFile(raw: unknown): StoreParse<Saved> {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return { ok: false, why: "not an object" };
  const r = raw as { version?: unknown; revision?: unknown };
  const v = r.version;
  if (typeof v === "number" && v > VERSION) return { ok: false, newer: true, why: `version ${v}; this Sova reads ${VERSION}` };
  if (v !== VERSION && v !== 1) return { ok: false, why: "its version is not one this Sova wrote" };
  const revision = v === 1 ? 0 : r.revision;
  if (typeof revision !== "number" || !Number.isSafeInteger(revision) || revision < 0) return { ok: false, why: "its revision is not a whole number" };
  const checked = checkKeyboardSets(raw);
  return checked.ok ? { ok: true, value: { revision, document: checked.value } } : { ok: false, why: checked.why };
}

const write = (file: string, { revision, document }: Saved): void => writeJsonStore(file, { version: VERSION, revision, sets: document.sets }, { pretty: true });

/** The last failure to write a completed file, by file: the page reads again at every return, so each is logged once. */
const fillFailed = new Map<string, string>();

/** The read sets with every default frozen, written back at the same revision when that completed them. */
function completed(file: string, read: Saved, release: KeyRelease, missing: boolean): Saved {
  const document = fillDefaults(read.document, release);
  if (document === read.document && !missing) return read;
  const full = { revision: read.revision, document };
  try {
    write(file, full);
    fillFailed.delete(file);
  } catch (err) {
    const why = (err as Error).message.replace(/\.\d+\.[0-9a-f]{8}\.tmp/g, ""); // the temporary file is named afresh each try
    if (fillFailed.get(file) !== why) console.warn(`[state] keyboard sets: couldn't save the default keys into ${file} (${why}); they are in force, and the next read tries again`);
    fillFailed.set(file, why);
  }
  return full;
}

/** Settings → Keyboard's sets in force, as the read point (rule R3; shared/settings-kit/read-point.ts): the value the
    `keyboard.sets` declaration names, what is stored and why, read afresh at every call through the file's own read
    (the completion that folds Sova's defaults into each set included). A newer or damaged file isn't a value: the
    defaults stand in, as the row's GET answers it. An unreadable file reads as the defaults here; the row's GET still
    says it couldn't be read. */
export type KeyboardSetsInForce = InForceOf<"keyboard.sets">;

/** The sets in the file as stored (parsed JSON), or undefined: the in-force rule's document. */
function fileDoc(file: string): unknown {
  try {
    return JSON.parse(readFileSync(file, "utf8")) as unknown;
  } catch {
    return undefined;
  }
}

/** The read point over one file answer: state ok holds the completed sets; a newer or damaged file holds nothing. */
function inForceOver(answer: KeyboardSetsAnswer | null, doc: unknown): KeyboardSetsInForce {
  return {
    "keyboard.sets": inForce(KEYBOARD["keyboard.sets"], {
      doc,
      parse: () => (answer?.state === "ok" ? answer.document.sets : undefined),
    }),
  };
}

export function keyboardSetsInForce(file = keyboardSetsPath(), release: KeyRelease = THIS_RELEASE): KeyboardSetsInForce {
  const doc = fileDoc(file);
  let answer: KeyboardSetsAnswer | null = null;
  try {
    answer = readSets(file, release);
  } catch {
    answer = null;
  }
  return inForceOver(answer, doc);
}

/** What GET answers, completed (see the top of this file). Missing: the default document at revision 0. Damaged: kept
    aside by readStore, the default document at revision 0, said once. Newer: the default document, and a save is refused
    until Sova is updated. Unreadable (the file system refused the read): thrown, so the page says it couldn't read them.
    Its sets are the read point's value (keyboardSetsInForce). */
export function readKeyboardSets(file = keyboardSetsPath(), release: KeyRelease = THIS_RELEASE): KeyboardSetsAnswer {
  const a = readSets(file, release);
  if (a.state !== "ok") return a;
  return { state: "ok", revision: a.revision, document: { sets: inForceOver(a, fileDoc(file))["keyboard.sets"].value } };
}

/** The file's answer as the owner reads it (state, revision, completed document); throws when unreadable. */
function readSets(file: string, release: KeyRelease): KeyboardSetsAnswer {
  const r = readStore(file, parseKeyboardSetsFile, { label: "keyboard sets" });
  if (r.state === "ok") return { state: "ok", ...completed(file, r.value, release, false) };
  if (r.state === "missing") return { state: "ok", ...completed(file, { revision: 0, document: defaultKeyboardSets() }, release, true) };
  if (r.state === "unreadable") throw new Error(`Sova can't read ${KEYBOARD_SETS_FILE} right now (${r.why}).`);
  return { state: r.state, revision: 0, document: defaultKeyboardSets() };
}

export type KeyboardSetsWrite = { ok: true; answer: KeyboardSetsAnswer } | { ok: false; status: 400 | 409 | 503; refusal: KeyboardSetsRefusal | { error: string } };

/** Check, complete and save the whole document at `revision + 1`, when `revision` is the saved one. A newer Sova's file, or one
    the last read found damaged in place or couldn't read, stays as it is. */
export function writeKeyboardSets(body: unknown, file = keyboardSetsPath(), release: KeyRelease = THIS_RELEASE): KeyboardSetsWrite {
  const b = (body && typeof body === "object" && !Array.isArray(body) ? body : {}) as { revision?: unknown; document?: unknown };
  if (typeof b.revision !== "number" || !Number.isSafeInteger(b.revision) || b.revision < 0)
    return { ok: false, status: 400, refusal: { error: "Expected { revision, document: { sets: [{ id, name, defaults, overrides }] } }." } };
  const checked = checkKeyboardSets(b.document);
  if (!checked.ok) return { ok: false, status: 400, refusal: { error: checked.why } };
  // Read first: a newer or unreadable file is known blocked before anything is written over it, and the revision a
  // save must carry is the one on disk now (the read, the compare and the write run with nothing in between).
  let current: KeyboardSetsAnswer;
  try {
    current = readKeyboardSets(file, release);
  } catch (err) {
    return { ok: false, status: 503, refusal: { error: (err as Error).message } };
  }
  if (current.state === "newer")
    return {
      ok: false,
      status: 409,
      refusal: { code: "newer", error: "These keys were saved by a newer Sova; this copy can't change them until it's updated.", revision: 0, document: current.document },
    };
  if (b.revision !== current.revision)
    return {
      ok: false,
      status: 409,
      refusal: { code: "stale", error: "These keys were changed in another window.", revision: current.revision, document: current.document },
    };
  // A damaged file has no saved sets: what it answered is the default document, which froze nothing.
  const next = { revision: current.revision + 1, document: fillDefaults(checked.value, release, current.state === "ok" ? current.document : undefined) };
  try {
    write(file, next);
  } catch (err) {
    if (err instanceof StoreBlockedError) return { ok: false, status: 503, refusal: { error: `${err.message}.` } };
    throw err;
  }
  return { ok: true, answer: { state: "ok", ...next } };
}

const NO_STORE = { "Cache-Control": "no-store" };
const capped = bodyLimit({ maxSize: KEYBOARD_SETS_MAX_BYTES, onError: (c) => c.json({ error: "Keyboard sets are kept up to 4 MB; this save is larger." }, 413) });

/** GET and PUT `/api/settings/keybindings`. `release`: the defaults to freeze (tests stand in a later Sova's). */
export function registerKeybindingRoutes(app: Hono, file: () => string = keyboardSetsPath, release: KeyRelease = THIS_RELEASE): void {
  app.get("/api/settings/keybindings", (c) => {
    try {
      return c.json(readKeyboardSets(file(), release), 200, NO_STORE);
    } catch (err) {
      return c.json({ error: (err as Error).message }, 503, NO_STORE);
    }
  });
  app.put("/api/settings/keybindings", capped, async (c) => {
    let body: unknown;
    try {
      body = await c.req.json();
    } catch {
      return c.json({ error: "Expected JSON body { revision, document: { sets: [{ id, name, defaults, overrides }] } }." }, 400);
    }
    const r = writeKeyboardSets(body, file(), release);
    return r.ok ? c.json(r.answer, 200, NO_STORE) : c.json(r.refusal, r.status, NO_STORE);
  });
}
