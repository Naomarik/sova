// Settings → Keyboard's browser keys reach the page through one client source each (rule R3/R4): src/lib/keyboard-sets.ts
// owns browser-keyboard-set (`sova:keyboard-set`, the set in force in this browser) and the browser-keyboard-keys mirror
// (`sova:keyboard-keys`, the keys last in force here); src/lib/keyboard-edits.ts owns browser-keyboard-dismissed
// (`sova:keyboard-defaults-dismissed`, the changed defaults dismissed here). The rule, not a fixed list: every product
// file under src/ is scanned for a key literal or one of the key names. No file is exempt but the two sources. The
// screen's wiring and the form call the sources' exported functions; neither opens storage itself.
// Time (R6): under 0.1 s fresh (a text scan of src/).
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { test } from "node:test";

const ROOT = join(import.meta.dirname, "..", "..");
const SRC = join(ROOT, "src");
const SETS = "src/lib/keyboard-sets.ts";
const EDITS = "src/lib/keyboard-edits.ts";

/** Every product source file under src/ (never a test or test helper). */
const productFiles = (dir = SRC): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = join(dir, e.name);
    if (e.isDirectory()) return productFiles(p);
    return /\.tsx?$/.test(e.name) && !/\.test\.(?:helper\.)?(?:ts|tsx)$/.test(e.name) ? [p] : [];
  });
const rel = (p: string): string => relative(ROOT, p).replace(/\\/g, "/");

/** The three browser keys' names, and their literal values. */
const KEY_NAME = /\b(?:KEYBOARD_SET_KEY|REMEMBERED_KEY|DISMISSED_KEY)\b/g;
const KEY_LITERAL = /["'`]sova:keyboard-(?:set|keys|defaults-dismissed)["'`]/g;

/** Product files allowed to name or open the keys, each with why. No other file may. */
const ALLOW: Readonly<Record<string, string>> = {
  [SETS]: "the one client source of browser-keyboard-set and the browser-keyboard-keys mirror: it reads, validates, writes, picks and puts the keys in force",
  [EDITS]: "the one client source of browser-keyboard-dismissed: it reads, writes and forgets what this browser dismissed",
};

test("the scans read the forms they must refuse", () => {
  const hits = (s: string) => [...s.matchAll(KEY_NAME)].length + [...s.matchAll(KEY_LITERAL)].length;
  for (const s of ['localStorage.getItem("sova:keyboard-set")', "readKey(localStorage, KEYBOARD_SET_KEY)", "const k = REMEMBERED_KEY", "removeKey(localStorage, DISMISSED_KEY)", 'store.setItem("sova:keyboard-defaults-dismissed", v)']) {
    assert.ok(hits(s) > 0, s);
  }
  for (const s of ["readPick()", "pickSet(id)", 'import { dismissMoved } from "./keyboard-edits"', "localStorage.getItem(k)", "// the saved pick stays in this browser"]) {
    assert.equal(hits(s), 0, s);
  }
});

test("the browser keys are named or opened only through their client sources across the whole client tree", async () => {
  // The sources read and write every key they own (`readPick`/`pickSet` for the pick, `putInForce` for the remembered
  // keys, `readDismissed`/`dismissMoved`/`forgetDismissed` for the dismissal), so the form and the proof call them.
  // Imported at run time (no storage here): the exports are the functions the scan below allows.
  const savedStorage = (globalThis as Record<string, unknown>).localStorage;
  (globalThis as Record<string, unknown>).localStorage = { getItem: () => null, setItem: () => {}, removeItem: () => {} };
  try {
    const sets = (await import("./keyboard-sets")) as Record<string, unknown>;
    const edits = (await import("./keyboard-edits")) as Record<string, unknown>;
    for (const name of ["pickSet", "forgetPick", "loadKeyboardSets", "applyKeyboardSetsAnswer", "restoreConfirmed", "activeSet", "keyboardSets"])
      assert.equal(typeof sets[name], "function", `${SETS} exports ${name}`);
    for (const name of ["dismissMoved", "forgetDismissed", "tellsMoved"]) assert.equal(typeof edits[name], "function", `${EDITS} exports ${name}`);
  } finally {
    if (savedStorage === undefined) delete (globalThis as Record<string, unknown>).localStorage;
    else (globalThis as Record<string, unknown>).localStorage = savedStorage;
  }
  const offenders: string[] = [];
  for (const file of productFiles()) {
    const path = rel(file);
    if (path in ALLOW) continue;
    const text = readFileSync(file, "utf8");
    const hits = [...text.matchAll(KEY_NAME), ...text.matchAll(KEY_LITERAL)].map((m) => m[0]);
    if (hits.length) offenders.push(`${path}: ${[...new Set(hits)].join(", ")}`);
  }
  assert.deepEqual(offenders, [], "read, validate and write the browser keys through src/lib/keyboard-sets.ts or src/lib/keyboard-edits.ts; allow-list a file only with its why");
  // The stores' declared owners are those same modules, so the declarations and the scan agree.
  const { STORES } = (await import("../../shared/settings/stores")) as { STORES: Record<string, { owner: string }> };
  for (const [id, owner] of [
    ["browser-keyboard-set", SETS],
    ["browser-keyboard-keys", SETS],
    ["browser-keyboard-dismissed", EDITS],
  ] as const)
    assert.equal(STORES[id]?.owner, owner, `${id}'s owner is ${owner}`);
});
