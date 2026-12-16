// Settings → Keyboard's keyboard sets (shared/keyboard-sets.ts): kept in `<state root>/keyboard-sets.json`, so every
// device on this server shows the same sets. Which set is in force is each browser's own pick (src/lib/keyboard-sets),
// never saved here.
//
// GET answers `{state, revision, document}`: the saved sets (one "Default" set with no overrides when none is saved),
// the revision they were saved at, and whether the file read cleanly (`ok`), was saved by a newer Sova (`newer`: the
// default document, and saves are refused) or was damaged and kept aside (`damaged`: the default document, once).
// PUT `{revision, document}` replaces the whole document after `checkKeyboardSets`, only when `revision` is the saved
// one: an out-of-date save answers 409 `{code: "stale"}` with the saved document, a newer Sova's file 409
// `{code: "newer"}` with the default one. A body over 4 MB is refused unread.
//
// Access: past Sova's gate, any caller here may read and change them. Over the mesh, reading needs the `sessions`
// grant and changing them the `admin` grant (server/mesh/access.ts, `settings`). Extension keys can't write here.
import { join } from "node:path";
import type { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import {
  checkKeyboardSets,
  defaultKeyboardSets,
  KEYBOARD_SETS_MAX_BYTES,
  type KeyboardSets,
  type KeyboardSetsAnswer,
  type KeyboardSetsRefusal,
} from "../shared/keyboard-sets";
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

/** What GET answers. Missing: the default document at revision 0. Damaged: kept aside by readStore, the default
    document at revision 0, said once. Newer: the default document, and a save is refused until Sova is updated.
    Unreadable (the file system refused the read): thrown, so the page says it couldn't read them. */
export function readKeyboardSets(file = keyboardSetsPath()): KeyboardSetsAnswer {
  const r = readStore(file, parseKeyboardSetsFile, { label: "keyboard sets" });
  if (r.state === "ok") return { state: "ok", ...r.value };
  if (r.state === "missing") return { state: "ok", revision: 0, document: defaultKeyboardSets() };
  if (r.state === "unreadable") throw new Error(`Sova can't read ${KEYBOARD_SETS_FILE} right now (${r.why}).`);
  return { state: r.state, revision: 0, document: defaultKeyboardSets() };
}

export type KeyboardSetsWrite = { ok: true; answer: KeyboardSetsAnswer } | { ok: false; status: 400 | 409 | 503; refusal: KeyboardSetsRefusal | { error: string } };

/** Check and save the whole document at `revision + 1`, when `revision` is the saved one. A newer Sova's file, or one
    the last read found damaged in place or couldn't read, stays as it is. */
export function writeKeyboardSets(body: unknown, file = keyboardSetsPath()): KeyboardSetsWrite {
  const b = (body && typeof body === "object" && !Array.isArray(body) ? body : {}) as { revision?: unknown; document?: unknown };
  if (typeof b.revision !== "number" || !Number.isSafeInteger(b.revision) || b.revision < 0)
    return { ok: false, status: 400, refusal: { error: "Expected { revision, document: { sets: [{ id, name, defaults, overrides }] } }." } };
  const checked = checkKeyboardSets(b.document);
  if (!checked.ok) return { ok: false, status: 400, refusal: { error: checked.why } };
  // Read first: a newer or unreadable file is known blocked before anything is written over it, and the revision a
  // save must carry is the one on disk now (the read, the compare and the write run with nothing in between).
  let current: KeyboardSetsAnswer;
  try {
    current = readKeyboardSets(file);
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
  const revision = current.revision + 1;
  try {
    writeJsonStore(file, { version: VERSION, revision, sets: checked.value.sets }, { pretty: true });
  } catch (err) {
    if (err instanceof StoreBlockedError) return { ok: false, status: 503, refusal: { error: `${err.message}.` } };
    throw err;
  }
  return { ok: true, answer: { state: "ok", revision, document: checked.value } };
}

const NO_STORE = { "Cache-Control": "no-store" };
const capped = bodyLimit({ maxSize: KEYBOARD_SETS_MAX_BYTES, onError: (c) => c.json({ error: "Keyboard sets are kept up to 4 MB; this save is larger." }, 413) });

/** GET and PUT `/api/settings/keybindings`. */
export function registerKeybindingRoutes(app: Hono, file: () => string = keyboardSetsPath): void {
  app.get("/api/settings/keybindings", (c) => {
    try {
      return c.json(readKeyboardSets(file()), 200, NO_STORE);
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
    const r = writeKeyboardSets(body, file());
    return r.ok ? c.json(r.answer, 200, NO_STORE) : c.json(r.refusal, r.status, NO_STORE);
  });
}
