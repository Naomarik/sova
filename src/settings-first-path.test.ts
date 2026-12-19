// Settings stays off the app's first load: walking every static import from src/main.tsx (never an `import()`, never
// a type-only import), no module on that path is a settings declaration, Kit's pages or kit, the find index, or a
// Settings screen. Only the openers (settings-nav, the address parser, the import-free screen-name table) and the
// form components the whole app uses are on it. The first-load size limit (scripts/bundle-size.ts) is the byte guard;
// this names what may never ride on the first path, whatever its size.
import assert from "node:assert/strict";
import { existsSync, readFileSync, statSync } from "node:fs";
import { dirname, relative, resolve } from "node:path";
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
  [/^src\/lib\/settings\/(search|find-world|find-facts|page-sections|screen-scope|where-when)\.ts$/, "the frame's lazy parts"],
  [/^src\/components\/[A-Za-z]*Settings\.tsx$/, "a Settings screen"],
  [/^src\/components\/settings\//, "a Settings screen's part"],
];

function staticImports(file: string): string[] {
  const src = ts.createSourceFile(file, readFileSync(file, "utf8"), ts.ScriptTarget.Latest, true, file.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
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

test("no settings declaration, Kit page or kit, find index or Settings screen is on the app's first load", () => {
  const seen = new Map<string, string>([[MAIN, ""]]);
  const queue = [MAIN];
  while (queue.length) {
    const file = queue.shift()!;
    for (const spec of staticImports(file)) {
      const next = resolveSpec(file, spec);
      if (next && !seen.has(next)) {
        seen.set(next, file);
        queue.push(next);
      }
    }
  }
  const rel = (f: string) => relative(ROOT, f).replace(/\\/g, "/");
  const chain = (f: string): string => (seen.get(f) ? `${chain(seen.get(f)!)} → ${rel(f)}` : rel(f));
  const found = [...seen.keys()].flatMap((f) => NEVER.filter(([re]) => re.test(rel(f))).map(([, what]) => `${what}: ${chain(f)}`));
  assert.deepEqual(found, []);
  // The walk itself reaches the openers, so an empty answer isn't a walk that went nowhere.
  for (const opener of ["src/lib/settings-nav.ts", "src/lib/settings/address.ts", "shared/settings-screen-names.ts"]) {
    assert.ok([...seen.keys()].some((f) => rel(f) === opener), `${opener} is on the first path`);
  }
});
