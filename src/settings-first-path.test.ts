// Settings stays off the app's first load: walking every import from src/main.tsx that runs when its module loads
// (a static import, or an `import()` outside every function; never a type-only import, never an `import()` a function
// makes later), no module on that path is a settings declaration, Kit's pages, kit or form rows, the find index, or a
// Settings screen. Only the openers (settings-nav, the address parser, the import-free screen-name table) and the
// form components the whole app uses are on it. The first-load size limit (scripts/bundle-size.ts) is the byte guard;
// this names what may never ride on the first path, whatever its size.
//
// Its time is TypeScript's parse of the ~600 files on the path (each read once, then cached for every walk here).
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { walkImports } from "./import-walk.test.helper";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const MAIN = resolve(ROOT, "src/main.tsx");

/** Never on the first path: a pattern over the module's path from the repo root. */
const NEVER: readonly [RegExp, string][] = [
  [/^shared\/settings\//, "a settings declaration (shared/settings/*)"],
  [/^src\/lib\/settings-pages\//, "Kit's pages"],
  [/^src\/lib\/settings-kit\//, "the settings kit"],
  [/^src\/lib\/settings-forms\//, "a screen's form"],
  [/^src\/components\/form\/(rows|list-row|model-row|editor)\.tsx$|^src\/components\/form\/model-catalog\.ts$/, "the form kit's settings rows"],
  [/^src\/lib\/settings\/(search|find-world|find-facts|read-settings-facts|find-index|find-keys|page-sections|form-to-come|kit-drawn|screen-scope|where-when)\.ts$/, "the frame's lazy parts"],
  [/^src\/components\/[A-Za-z]*Settings\.tsx$/, "a Settings screen"],
  [/^src\/components\/settings\//, "a Settings screen's part"],
  [/^src\/lib\/settings-draft\.ts$/, "the Settings draft registry"],
  [/^src\/lib\/settings\/pages\//, "the frame's page list"],
  [/^src\/lib\/public-links-draft\.ts$/, "the Public links draft"],
  [/^src\/components\/SettingsChangeCard\.tsx$|^src\/lib\/settings-card-live\.ts$/, "the Settings change card"],
  [/^src\/lib\/extensions-settings\.ts$/, "Settings → Extensions' words"],
];

/** Walks every import from `main` that runs at load and answers each module on that path `NEVER` names, with its chain. */
const firstPath = (root: string, main: string) => walkImports(root, main, NEVER);

test("no settings declaration, Kit page or kit, find index or Settings screen is on the app's first load", () => {
  const { seen, found } = firstPath(ROOT, MAIN);
  assert.deepEqual(found, []);
  // The walk itself reaches the openers, so an empty answer isn't a walk that went nowhere.
  for (const opener of ["src/lib/settings-nav.ts", "src/lib/settings/address.ts", "shared/settings-screen-names.ts"]) {
    assert.ok(seen.includes(opener), `${opener} is on the first path`);
  }
});

// The walk's own edges, on a throwaway tree: what loads nothing passes, what loads the module fails.
test("the walk: a type-only import of a declaration passes, a value import of it fails", () => {
  const dir = mkdtempSync(join(tmpdir(), "first-path-"));
  try {
    mkdirSync(join(dir, "src"), { recursive: true });
    mkdirSync(join(dir, "shared/settings"), { recursive: true });
    writeFileSync(join(dir, "shared/settings/index.ts"), "export type Decl = { id: string };\nexport const ALL: Decl[] = [];\n");
    const run = (main: string) => {
      writeFileSync(join(dir, "src/main.tsx"), main);
      return firstPath(dir, join(dir, "src/main.tsx")).found;
    };
    const erased = [
      'import type { Decl } from "../shared/settings/index";',
      'import { type Decl } from "../shared/settings/index";',
      'export type { Decl } from "../shared/settings/index";',
    ];
    for (const line of erased) assert.deepEqual(run(`${line}\n`), [], line);
    const loads = [
      'import { ALL } from "../shared/settings/index";',
      'import { type Decl, ALL } from "../shared/settings/index";',
      'import "../shared/settings/index";',
      'export { ALL } from "../shared/settings/index";',
    ];
    // An import() at the top level runs as the module loads, wherever it sits outside a function.
    loads.push('void import("../shared/settings/index");', 'const ready = import("../shared/settings/index");', 'if (location.hash) await import("../shared/settings/index");');
    for (const line of loads) {
      assert.deepEqual(run(`${line}\n`), ["a settings declaration (shared/settings/*): src/main.tsx → shared/settings/index.ts"], line);
    }
    // An import() a function makes runs later, if ever: it is off the path.
    const later = [
      'export const load = () => import("../shared/settings/index");',
      'export function load() { return import("../shared/settings/index"); }',
      'export const lazyScreen = lazy(() => import("../shared/settings/index"));',
      'export class Opener { open() { return import("../shared/settings/index"); } }',
    ];
    for (const line of later) assert.deepEqual(run(`${line}\n`), [], line);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
