import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const SRC = resolve(dirname(fileURLToPath(import.meta.url)), "..");

/** The module a file imports `name` from (a value import, as written), resolved to a path. */
function importedFrom(file: string, name: string): string {
  const path = resolve(SRC, file);
  const src = ts.createSourceFile(path, readFileSync(path, "utf8"), ts.ScriptTarget.Latest, true, path.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  for (const node of src.statements) {
    if (!ts.isImportDeclaration(node) || !ts.isStringLiteral(node.moduleSpecifier)) continue;
    const named = node.importClause?.namedBindings;
    if (named && ts.isNamedImports(named) && named.elements.some((e) => !e.isTypeOnly && e.name.text === name)) {
      return resolve(dirname(path), node.moduleSpecifier.text);
    }
  }
  throw new Error(`${file} imports no ${name}`);
}

// The app sets the list's refresh through one module, Settings → Extensions calls it through another (its words'
// module re-exports it). If either ever reaches a copy of its own, an install in Settings stops refreshing the list.
test("Settings → Extensions' change reaches the very refresh the app sets", async () => {
  const setter = (await import(importedFrom("App.tsx", "setExtensionListRefresh"))) as { setExtensionListRefresh: (fn: () => void) => void };
  const caller = (await import(importedFrom("components/ExtensionsSettings.tsx", "extensionListChanged"))) as { extensionListChanged: () => void };
  let calls = 0;
  setter.setExtensionListRefresh(() => calls++);
  caller.extensionListChanged();
  assert.equal(calls, 1);
  setter.setExtensionListRefresh(() => {});
});
