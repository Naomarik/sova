// Settings stays off the app's first load: walking every import from src/main.tsx that runs when its module loads
// (a static import, or an `import()` outside every function; never a type-only import, never an `import()` a function
// makes later), no module on that path is a settings declaration, Kit's pages, kit or form rows, the find index, or a
// Settings screen. Only the openers (settings-nav, the address parser, the import-free screen-name table) and the
// form components the whole app uses are on it. The first-load size limit (scripts/bundle-size.ts) is the byte guard;
// this names what may never ride on the first path, whatever its size.
//
// Its time is TypeScript's parse of the ~600 files on the path (each read once, then cached for every walk here).
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const MAIN = resolve(ROOT, "src/main.tsx");

/** Never on the first path: a pattern over the module's path from the repo root. */
const NEVER: readonly [RegExp, string][] = [
  [/^shared\/settings\//, "a settings declaration (shared/settings/*)"],
  [/^src\/lib\/settings-pages\//, "Kit's pages"],
  [/^src\/lib\/settings-kit\//, "the settings kit"],
  [/^src\/lib\/settings-forms\//, "a screen's form"],
  [/^src\/components\/form\/(rows|list-row|model-row|editor)\.tsx$|^src\/components\/form\/model-catalog\.ts$/, "the form kit's settings rows"],
  [/^src\/lib\/settings\/(search|find-world|find-facts|find-index|find-keys|page-sections|kit-drawn|screen-scope|where-when)\.ts$/, "the frame's lazy parts"],
  [/^src\/components\/[A-Za-z]*Settings\.tsx$/, "a Settings screen"],
  [/^src\/components\/settings\//, "a Settings screen's part"],
  [/^src\/lib\/settings-draft\.ts$/, "the Settings draft registry"],
  [/^src\/lib\/settings\/pages\//, "the frame's page list"],
  [/^src\/lib\/public-links-draft\.ts$/, "the Public links draft"],
  [/^src\/components\/SettingsChangeCard\.tsx$|^src\/lib\/settings-card-live\.ts$/, "the Settings change card"],
  [/^src\/lib\/extensions-settings\.ts$/, "Settings → Extensions' words"],
];

/** A file's imports that run when it loads, parsed once per run (keyed by path and text, so a throwaway tree's rewrite reparses). */
const parsed = new Map<string, string[]>();

function loadImports(file: string): string[] {
  const text = readFileSync(file, "utf8");
  const key = `${file}\0${text}`;
  const hit = parsed.get(key);
  if (hit) return hit;
  const src = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, file.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const out: string[] = [];
  for (const node of src.statements) {
    if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier)) {
      const c = node.importClause;
      // A type-only import, or one whose every name is a type, is erased: it loads nothing.
      const erased = !!c && (c.isTypeOnly || (!c.name && !!c.namedBindings && ts.isNamedImports(c.namedBindings) && c.namedBindings.elements.length > 0 && c.namedBindings.elements.every((e) => e.isTypeOnly)));
      if (!erased) out.push(node.moduleSpecifier.text);
    }
    if (ts.isExportDeclaration(node) && node.moduleSpecifier && ts.isStringLiteral(node.moduleSpecifier) && !node.isTypeOnly) out.push(node.moduleSpecifier.text);
  }
  // An `import()` runs at load unless a function holds it (a function runs it later, if ever: `lazy(() => import(…))`).
  if (text.includes("import(")) {
    const visit = (node: ts.Node): void => {
      if (ts.isFunctionLike(node)) return;
      if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword && node.arguments[0] && ts.isStringLiteral(node.arguments[0])) out.push(node.arguments[0].text);
      ts.forEachChild(node, visit);
    };
    visit(src);
  }
  parsed.set(key, out);
  return out;
}

function resolveSpec(from: string, spec: string): string | null {
  if (!spec.startsWith(".")) return null;
  const base = resolve(dirname(from), spec.replace(/\?.*$/, ""));
  for (const f of [base, `${base}.ts`, `${base}.tsx`, resolve(base, "index.ts"), resolve(base, "index.tsx")]) {
    if (existsSync(f) && statSync(f).isFile() && /\.tsx?$/.test(f)) return f;
  }
  return null;
}

/** Walks every static import from `main` and answers each module on that path that `NEVER` names, with its chain. */
function firstPath(root: string, main: string): { seen: string[]; found: string[] } {
  const seen = new Map<string, string>([[main, ""]]);
  const queue = [main];
  while (queue.length) {
    const file = queue.shift()!;
    for (const spec of loadImports(file)) {
      const next = resolveSpec(file, spec);
      if (next && !seen.has(next)) {
        seen.set(next, file);
        queue.push(next);
      }
    }
  }
  const rel = (f: string) => relative(root, f).replace(/\\/g, "/");
  const chain = (f: string): string => (seen.get(f) ? `${chain(seen.get(f)!)} → ${rel(f)}` : rel(f));
  const found = [...seen.keys()].flatMap((f) => NEVER.filter(([re]) => re.test(rel(f))).map(([, what]) => `${what}: ${chain(f)}`));
  return { seen: [...seen.keys()].map(rel), found };
}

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
