// Settings → Keyboard's keyboard sets (shared/keyboard-sets.ts): kept in `<state root>/keyboard-sets.json`, so every
// device on this server shows the same keys. GET answers the saved document (one "Default" set with no overrides when
// none is saved); PUT replaces the whole document after `checkKeyboardSets`. Reading and changing are any gated caller's,
// like the other appearance settings: a key binding opens nothing a caller couldn't open itself.
import { join } from "node:path";
import type { Hono } from "hono";
import { checkKeyboardSets, defaultKeyboardSets, type KeyboardSets } from "../shared/keyboard-sets";
import { readStore, StoreBlockedError, writeJsonStore, type StoreParse } from "./state-file";
import { stateRoot } from "./state-root";

export const KEYBOARD_SETS_FILE = "keyboard-sets.json";
const VERSION = 1;

export const keyboardSetsPath = (): string => join(stateRoot(), KEYBOARD_SETS_FILE);

/** `{version: 1, active, sets}`: a higher version is a newer Sova's (writes refused), anything the check refuses is damaged. */
export function parseKeyboardSetsFile(raw: unknown): StoreParse<KeyboardSets> {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return { ok: false, why: "not an object" };
  const v = (raw as { version?: unknown }).version;
  if (typeof v === "number" && v > VERSION) return { ok: false, newer: true, why: `version ${v}; this Sova reads ${VERSION}` };
  if (v !== VERSION) return { ok: false, why: "its version is not one this Sova wrote" };
  const checked = checkKeyboardSets(raw);
  return checked.ok ? { ok: true, value: checked.value } : { ok: false, why: checked.why };
}

/** The saved sets. Missing, or damaged (kept aside by readStore): the default document. Newer or unreadable: the default
    too, and a save is refused until the file can be read. */
export function readKeyboardSets(file = keyboardSetsPath()): KeyboardSets {
  const r = readStore(file, parseKeyboardSetsFile, { label: "keyboard sets" });
  return r.state === "ok" ? r.value : defaultKeyboardSets();
}

/** Check and save the whole document; the saved form, or the refusal's sentence. A file the last read refused stays as it
    is (StoreBlockedError's sentence). */
export function writeKeyboardSets(body: unknown, file = keyboardSetsPath()): { value: KeyboardSets } | { error: string; status: 400 | 409 } {
  const checked = checkKeyboardSets(body);
  if (!checked.ok) return { error: checked.why, status: 400 };
  // Read first, so a newer or unreadable file is known blocked before anything is written over it.
  readStore(file, parseKeyboardSetsFile, { label: "keyboard sets" });
  try {
    writeJsonStore(file, { version: VERSION, ...checked.value }, { pretty: true });
  } catch (err) {
    if (err instanceof StoreBlockedError) return { error: `${err.message}.`, status: 409 };
    throw err;
  }
  return { value: checked.value };
}

const NO_STORE = { "Cache-Control": "no-store" };

/** GET and PUT `/api/settings/keybindings`. */
export function registerKeybindingRoutes(app: Hono, file: () => string = keyboardSetsPath): void {
  app.get("/api/settings/keybindings", (c) => c.json(readKeyboardSets(file()), 200, NO_STORE));
  app.put("/api/settings/keybindings", async (c) => {
    let body: unknown;
    try {
      body = await c.req.json();
    } catch {
      return c.json({ error: "Expected JSON body { active, sets: [{ id, name, overrides }] }." }, 400);
    }
    const r = writeKeyboardSets(body, file());
    return "error" in r ? c.json({ error: r.error }, r.status) : c.json(r.value, 200, NO_STORE);
  });
}
