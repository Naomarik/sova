// Settings → Themes' browser keys reach the page through one client source (rule R3/R4): src/lib/theme.ts owns
// browser-theme (`sova:theme`), browser-typography (`sova:typography`) and browser-text-size (`sova:text-size`),
// reading, validating, writing and painting all three. The rule, not a fixed list: every product file under src/ is
// scanned for a key literal or one of the key names. The only exemptions are the source itself, the key constants in
// src/lib/typography.ts, and the classic pre-paint script src/lib/theme-prepaint.ts (index.html inlines it, so it
// must read the theme key with no module system; that read is the `next-reload` place proven in
// server/settings-proof/themes.test.ts). The list read and its reconcile (src/lib/theme.ts refreshThemes) and the
// screen's wiring (src/lib/themes-screen.tsx) call the source's exported functions; neither opens storage itself.
// Time (R6): under 0.1 s fresh (a text scan of src/).
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { test } from "node:test";

const ROOT = join(import.meta.dirname, "..", "..");
const SRC = join(ROOT, "src");
const SOURCE = "src/lib/theme.ts";

/** Every product source file under src/ (never a test or test helper). */
const productFiles = (dir = SRC): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = join(dir, e.name);
    if (e.isDirectory()) return productFiles(p);
    return /\.tsx?$/.test(e.name) && !/\.test\.(?:helper\.)?(?:ts|tsx)$/.test(e.name) ? [p] : [];
  });
const rel = (p: string): string => relative(ROOT, p).replace(/\\/g, "/");

/** The three browser keys' names, and their literal values. */
const KEY_NAME = /\b(?:THEME_KEY|TYPOGRAPHY_KEY|TEXT_SIZE_KEY)\b/g;
const KEY_LITERAL = /["'`]sova:(?:theme|typography|text-size)["'`]/g;

/** Product files allowed to name or open the keys, each with why. No other file may. */
const ALLOW: Readonly<Record<string, string>> = {
  [SOURCE]: "the one client source: it reads, validates, writes and paints all three browser keys",
  "src/lib/theme-prepaint.ts": "index.html's inlined pre-paint script reads the theme key before any module runs (the next-reload place)",
  "src/lib/typography.ts": "defines TYPOGRAPHY_KEY and TEXT_SIZE_KEY (and the catalogue they persist)",
};

test("the scans read the forms they must refuse", () => {
  const hits = (s: string) => [...s.matchAll(KEY_NAME)].length + [...s.matchAll(KEY_LITERAL)].length;
  for (const s of ['localStorage.getItem("sova:theme")', 'readKey(localStorage, THEME_KEY)', "const k = TYPOGRAPHY_KEY", "removeKey(localStorage, TEXT_SIZE_KEY)", 'store.setItem("sova:text-size", v)']) {
    assert.ok(hits(s) > 0, s);
  }
  for (const s of ["themeMode()", "readThemeRecord()", 'import { setThemePick } from "./theme"', "localStorage.getItem(k)", "// the saved key stays in this browser"]) {
    assert.equal(hits(s), 0, s);
  }
});

test("the browser keys are named or opened only through src/lib/theme.ts across the whole client tree", async () => {
  // The source reads and writes all three stores and paints the window (`paint`), so the form and the proof call it.
  // Imported at run time (no storage here): the exports are the functions the scan below allows.
  const savedStorage = (globalThis as Record<string, unknown>).localStorage;
  (globalThis as Record<string, unknown>).localStorage = { getItem: () => null, setItem: () => {}, removeItem: () => {} };
  try {
    const source = (await import("./theme")) as Record<string, unknown>;
    for (const name of ["readThemeRecord", "setThemeMode", "setThemePick", "pickTheme", "setTypography", "setTextSize", "clearTypography", "refreshThemes", "applyStoredTheme"])
      assert.equal(typeof source[name], "function", `${SOURCE} exports ${name}`);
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
  assert.deepEqual(offenders, [], "read, validate and write the browser keys through src/lib/theme.ts; allow-list a file only with its why");
  // The three stores' declared owner is that same module, so the declarations and the scan agree.
  const { STORES } = (await import("../../shared/settings/stores")) as { STORES: Record<string, { owner: string }> };
  for (const id of ["browser-theme", "browser-typography", "browser-text-size"]) assert.equal(STORES[id]?.owner, SOURCE, `${id}'s owner is src/lib/theme.ts`);
});
