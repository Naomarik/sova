// Run: pnpm test src/lib/settings-kit-r1-closure.test.ts
// The R1 render check's compile stays small: for every screen component a test hands the R1 helper, the modules the
// helper compiles for Solid's SSR build (PageView plus that component, and every .tsx they reach) stay under a budget.
// It counts what the helper itself compiled and the check loads, by following the compiled files' imports (no walk of
// its own; a type-only import the helper also compiles isn't counted). One lazy import() in Markdown.tsx, reached
// through ui.tsx's viewer, once made it most of the app: 106 modules loaded (159 compiled, 1.9 MB of source), 8-10 s
// cold for each R1 file; the guard must still catch that class. Budget (main-chat ruling on FR-2, option (a)): 32
// modules / 300 KB per screen component. Basis measured in FR-2 on feat/settings-accounts 20ff03e0f: cold compile is
// about 20 ms per kit-size module plus a fixed cost (~0.45-0.65 s tool load in a fresh process), so 32 modules compile
// in under 1 s and an Accounts-size test (28 modules, 265 KB) is 2.4-2.6 s cold, still under R6's 5 s ceiling; that
// ceiling sits at about 140-160 kit-size modules (>1 MB). 32 is 3.3x below the 106 loaded / 5x below the 159 compiled
// class and keeps the 300 KB byte cap.
// First run in a fresh checkout compiles (under 1 s); later runs reuse .cache/settings-kit-ssr.
import assert from "node:assert/strict";
import { mkdtempSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join, relative, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { compileSsr } from "./settings-kit/r1.test.helper";

const LIB = dirname(fileURLToPath(import.meta.url));
const PAGE_TSX = resolve(LIB, "../components/form/page.tsx");
const CACHE_DIR = resolve(LIB, "../../.cache/settings-kit-ssr");

/** Per screen: the most modules and compiled kilobytes the R1 check may compile (PageView's own share included). */
const MAX_MODULES = 32;
const MAX_KB = 300;

/** Every .tsx a test under src/lib hands the R1 helper as a screen's component (`component: new URL("…", import.meta.url)`). */
function components(): string[] {
  const found = new Set<string>();
  const walk = (dir: string): void => {
    for (const name of readdirSync(dir)) {
      const path = join(dir, name);
      if (statSync(path).isDirectory()) walk(path);
      else if (name.endsWith(".test.ts")) {
        for (const m of readFileSync(path, "utf8").matchAll(/component:\s*new URL\(\s*"([^"]+\.tsx)"\s*,\s*import\.meta\.url\s*\)/g)) found.add(resolve(dirname(path), m[1]!));
      }
    }
  };
  walk(LIB);
  return [...found].sort();
}

/** The compiled modules an output reaches: each file:// import into the helper's cache that is a compiled module. */
function closureOf(out: string): Map<string, number> {
  const seen = new Map<string, number>();
  const visit = (file: string): void => {
    if (seen.has(file)) return;
    const text = readFileSync(file, "utf8");
    seen.set(file, text.length);
    for (const m of text.matchAll(/(["'])(file:\/\/[^"'\s]+\.mjs)\1/g)) {
      const path = fileURLToPath(m[2]!);
      // A compiled module sits in a content-hash folder; the cache's own stubs (empty.mjs and the like) sit at its root.
      if (dirname(dirname(path)) === CACHE_DIR) visit(path);
    }
  };
  visit(out);
  return seen;
}

test("the R1 helper compiles a small graph for every screen component a test hands it", () => {
  const list = components();
  assert.ok(list.length > 0, "no test hands the R1 helper a screen component");
  const scratch = mkdtempSync(join(tmpdir(), "r1-closure-"));
  const over: string[] = [];
  for (const component of list) {
    const entry = join(scratch, `entry-${basename(component, ".tsx")}.tsx`);
    const rel = (p: string): string => relative(scratch, p);
    writeFileSync(entry, `export { PageView, tryAgain } from ${JSON.stringify(rel(PAGE_TSX))};\nexport * as screen from ${JSON.stringify(rel(component))};\n`);
    const modules = closureOf(compileSsr(entry));
    modules.delete([...modules.keys()][0]!); // the entry itself
    const kb = [...modules.values()].reduce((a, b) => a + b, 0) / 1024;
    if (modules.size > MAX_MODULES || kb > MAX_KB) over.push(`${relative(resolve(LIB, "../.."), component)}: ${modules.size} modules, ${kb.toFixed(0)} KB compiled`);
  }
  assert.deepEqual(
    over,
    [],
    `the R1 check compiles more than ${MAX_MODULES} modules or ${MAX_KB} KB for these screens: an import they reach (often ui.tsx, or a lazy import()) pulls in much of the app`,
  );
});
